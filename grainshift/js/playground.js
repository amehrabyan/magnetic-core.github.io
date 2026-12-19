"use strict";

// A scene is a grid of real materials. The same painter works at thumbnail
// resolution without ever running the engine or touching the player's grid.
const starterScenes = [
  { id: "reef", name: "Tide pool", brush: "fish", tip: "Add fish to the pool, then draw bubbles under them." },
  { id: "grove", name: "Sky garden", brush: "water", tip: "Water the seeds on the islands to grow flowers." },
  { id: "crater", name: "Lava lake", brush: "water", tip: "Pour into the crater for steam and basalt." },
];

function paintScene(id, w, h) {
  const cells = new Array(w * h);
  const noise = (x, y) => {
    const a = Math.sin(x * 37.1 + y * 91.7) * 15731;
    return a - Math.floor(a);
  };
  const put = (x, y, name, color, props) => {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const base = elements[name]._colors;
    const c = color ? parseColor(color) : base[Math.floor(noise(x, y) * base.length)];
    cells[x + y * w] = { name, c, props };
  };
  const oval = (cx, cy, rx, ry, name, color) => {
    for (let dy = -Math.floor(ry); dy <= ry; dy++) {
      for (let dx = -Math.floor(rx); dx <= rx; dx++) {
        if ((dx / rx) ** 2 + (dy / ry) ** 2 <= 1) put(cx + dx, cy + dy, name, color);
      }
    }
  };
  function tree(x, y, size) {
    const r = Math.max(2, Math.round(size));
    for (let i = 0; i <= r * 2; i++) {
      put(x, y - i, "wood", "#89433a");
      if (r > 3) put(x + 1, y - i, "wood", "#cc7653");
    }
    for (const d of [-1, 0, 1]) {
      const tx = x + d * r * .71, ty = y - r * (d ? 1.75 : 2.45);
      oval(tx, ty, r * .85, r * .72, "leaves", "#136063");
      oval(tx, ty - r * .24, r * .78, r * .65, "leaves", "#21ad76");
      oval(tx - r * .17, ty - r * .56, r * .5, r * .31, "leaves", "#8bdb61");
    }
  }
  function cloud(x, y, rain) {
    const body = rain ? "rain_cloud" : "cloud";
    const r = Math.min(h * .055, w * .033);
    oval(x, y, r * 3.1, r, body, "#8096c8");
    oval(x - r, y - r * .74, r * 1.45, r, body, "#c0d9fa");
    oval(x + r, y - r * .45, r * 1.55, r * .82, body, "#a6bde6");
  }
  if (id === "reef") {
    const surface = Math.round(h * .42);
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const floor = Math.round(h * (.85 + .045 * Math.sin(15 * u) - .05 * Math.cos(9 * u)));
      for (let y = surface; y < h; y++) {
        if (y < floor) put(x, y, "water");
        else put(x, y, "wet_sand", y === floor ? "#ffdc8d" : noise(x, y) < .42 ? "#bf8062" : "#d8996c");
      }
      // A rocky shelf with a narrow, continuously flowing spring.
      const lip = Math.round(w * .24);
      if (x <= lip) {
        const top = Math.floor(h * (.24 - .018 * Math.sin(u * 32)));
        const bottom = Math.max(top + 2, Math.floor(h * (.84 - u * 2.8)));
        for (let y = top; y <= bottom; y++) put(x, y, "rock_wall", noise(x, y) < .38 ? "#3a3d5d" : "#4e5178");
        put(x, top - 1, "grass", "#73c45a", { h: 0 });
        if (x === lip) {
          put(x, bottom, "spout", "#8fe9fb");
          for (let y = bottom + 1; y < surface; y++) put(x, y, "water");
        }
      }
    }
    // Draw plants over the finished water so branches on either side survive.
    for (let x = 6; x < w; x += 6) {
      const u = x / w;
      const floor = Math.round(h * (.85 + .045 * Math.sin(15 * u) - .05 * Math.cos(9 * u)));
      if (u > .13) {
        const height = Math.floor(h * (.05 + .18 * noise(x, 5)));
        for (let i = 1; i <= height; i++) {
          const coral = x % 3 === 0 && x % 4 !== 0;
          const stem = x + Math.round(Math.sin(i * .58));
          const color = coral ? "#fc707c" : "#1ac2a0";
          put(stem, floor - i, coral ? "coral" : "kelp", color, { g: 0 });
          if (i % 3 === 2) put(stem + (i % 2 ? 1 : -1), floor - i, coral ? "coral" : "kelp", color, { g: 0 });
        }
      }
    }
    tree(w * .1, h * .23 - 2, h * .055);
    cloud(w * .76, h * .19, false);
    for (let i = 0; i < w / 6; i++) {
      const x = w * (.25 + .72 * noise(i, 2)), y = h * (.51 + .19 * noise(i, 3));
      put(x, y, "fish", ["#ff983f", "#ffe16a", "#f85993"][i % 3]);
      put(x + 2, y - 2, "bubble", "#b3f7ff");
    }
  } else if (id === "grove") {
    for (const [center, level, radius] of [[.16,.42,.15],[.82,.5,.165],[.47,.71,.21]]) {
      const r = Math.round(radius * w), top = Math.round(h * level), cx = Math.round(center * w);
      for (let x = cx - r; x <= cx + r; x++) {
        const depth = Math.round(h * (.16 + .07 * noise(x, top)) * (1 - Math.abs(x - cx) / r));
        for (let i = 0; i <= depth + 1; i++) {
          const color = i < 2 ? "#88543d" : noise(x, i) < .4 ? "#3b354f" : "#53405b";
          put(x, top + i, i === 0 && Math.abs(x - cx) < r - 1 ? "dirt" : "rock_wall", color);
        }
        if (x % 4 === 0) put(x, top - 1, "flower_seed", "#f8cf68");
        else put(x, top - 1, "grass", x % 2 ? "#5cbc54" : "#a4d958", { h: 0 });
        if (x % 7 === 0) put(x, top + depth + 2, "vine", "#299572", { g: 5 });
        if (x % 9 === 1) {
          for (let i = 2; i <= 4; i++) put(x, top - i, "plant", "#43bf68");
          oval(x, top - 5, 1, 1, "petal", x % 2 ? "#ff6699" : "#ffc857");
        }
      }
      tree(cx - r * .15, top - 1, Math.min(r * .32, h * .1));
    }
    for (let x = 0; x < w; x++) for (let y = Math.floor(.94 * h); y < h; y++) put(x, y, "water");
    cloud(w * .43, h * .19, true);
    cloud(w * .68, h * .12, false);
    for (let i = 0; i < w / 5; i++) put(noise(i, 9) * w, noise(i, 6) * h * .82, "firefly", "#efff7c");
  } else if (id === "crater") {
    for (let x = 0; x < w; x++) {
      const u = Math.abs(x / w - .5), rim = .2;
      const edge = Math.max(0, u - rim);
      const height = .36 + edge * 1.75 + .025 * Math.sin(x * .7) + .045 * noise(x, 0);
      const top = Math.round(height * h);
      const floor = Math.round(h * (.5 + .37 * (1 - (u / rim) ** 2)));
      for (let y = top; y < h; y++) {
        if (u < rim && y <= floor) {
          if (y >= h * .43) put(x, y, "magma");
        } else {
          const bright = y < top + 2 || y === floor + 1;
          put(x, y, "wall", bright ? "#975063" : noise(x, y) > .7 ? "#543345" : "#37283e");
        }
      }
      if (u > .28) for (let y = Math.floor(.72 * h); y < top; y++) put(x, y, "water");
      if (u < .17 && x % 3 === 0) {
        for (let i = 0; i < 1 + h * .09 * noise(x, 9); i++) put(x, h * .43 - 1 - i, "fire");
        put(x, h * (.1 + noise(x, 2) * .24), "fire");
      }
      if (u > .28 && u < .33) put(x, h * (.14 + .09 * noise(x, 8)), "water");
    }
    cloud(w * .14, h * .18, true);
  }
  return cells;
}

const brushHints = {
  water: "Hold to pour. Try sand, seeds or magma.",
  sand: "Drag to build dunes. Add water to pack them.",
  salt_water: "Hold to pour. Try floating ice or adding fish.",
  sugar_water: "Pour a pool and add yeast to start fermentation.",
  foam: "Pour over water to form a layer of bubbles.",
  honey: "Hold to pour a thick stream that spreads slowly.",
  magma: "Pour water on top to make steam and basalt.",
  ice: "Drop into water to watch it float and melt.",
  spout: "Place a permanent water source above a pool.",
  fish: "Draw directly in a pool to add swimming fish.",
  bubble: "Draw underwater to release bubbles.",
  seeds: "Plant in soil and water to sprout.",
  plant: "Draw stems and watch the tips bloom.",
  sapling: "Plant in soil and water to grow a tree.",
  flower_seed: "Scatter over soil, then add water.",
  cloud: "Paint the sky for a light drizzle.",
  rain_cloud: "Draw a cloud to start a rain shower.",
  firefly: "Release a swarm of blinking lights.",
  heat: "Hold over material to heat it. Try boiling water.",
  cool: "Hold over material to chill it. Try freezing water.",
  oil: "Pour onto water to make a floating layer.",
  salt: "Sprinkle on ice or dissolve in water.",
  shock: "Drag along a wire to power a light bulb.",
  smash: "Hold over glass or rock to break it up.",
  pick: "Tap a pixel to switch to its material.",
  mix: "Drag through a pile to shuffle loose pixels.",
  drag: "Pull loose pixels. Shift also grabs walls.",
  paint: "Choose a color, then brush over existing pixels.",
  erase: "Drag over the drawing to remove pixels.",
  rainbow: "Draw a wall of shifting colors.",
  border: "Choose a color and speed, then draw a solid barrier.",
  rock_wall: "Build a dam or a bowl, then pour water into it.",
  rock: "Drop into water to sink or hot magma to melt.",
  steam: "Cool the vapor to turn it back into water.",
  select: "Drag a rectangle, then choose a tool or copy.",
  paste: "Tap to stamp. X and Y flip, Ctrl + . rotates."
};

let brushMessageTimer;
function showBrushMessage(text) {
  clearTimeout(brushMessageTimer);
  const hint = document.getElementById("brushHint");
  hint.textContent = text;
  brushMessageTimer = setTimeout(() => { hint.textContent = hint.title; }, 2200);
}

function describeBrush(e) {
  clearTimeout(brushMessageTimer);
  const active = document.getElementById("activeBrush");
  active.textContent = e.label || pretty(e.name);
  active.style.setProperty("--swatch", buttonStyle(e));
  const verb = e.tool ? "Use on existing pixels." : e.behavior === "LIQUID" ? "Hold to pour." :
    e.behavior === "WALL" ? "Draw a fixed shape." : e.state === "gas" ? "Drag to release a cloud." : "Tap or drag to draw.";
  const hint = brushHints[e.name] || e.desc || verb;
  document.getElementById("brushHint").textContent = hint;
  document.getElementById("brushHint").title = hint;
  if (e.name !== "sand") hideStarters();
}

function hideStarters() {
  document.getElementById("starters").hidden = true;
}

function loadScene(scene) {
  closeModal();
  pushUndo();
  clearInteraction();
  initGrid(W, H);
  paintScene(scene.id, W, H).forEach(({name, c, props}, i) => {
    createPixel(name, i % W, Math.floor(i / W), { c: c.slice(), ...props });
  });
  if (UI.replace) toggleReplace();
  selectElement(scene.brush);
  document.getElementById("brushHint").textContent = scene.tip;
  document.getElementById("brushHint").title = scene.tip;
  togglePause(false);
}

function sceneChoices(container) {
  for (const scene of starterScenes) {
    const button = document.createElement("button");
    const thumb = document.createElement("canvas");
    thumb.width = 80; thumb.height = 42;
    const ctx = thumb.getContext("2d");
    const sky = ctx.createLinearGradient(0, 0, 0, thumb.height);
    sky.addColorStop(0, "#161b3a");
    sky.addColorStop(1, ({reef:"#4e8ece", grove:"#796fb8", crater:"#d73542"})[scene.id]);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, thumb.width, thumb.height);
    ctx.fillStyle = "#c9deff";
    for (let i = 0; i < 14; i++) ctx.fillRect((i * 17) % 80, (i * 3 + 2) % 16, 1, 1);
    paintScene(scene.id, thumb.width, thumb.height).forEach(({name, c}, i) => {
      const y = Math.floor(i / thumb.width);
      ctx.fillStyle = name === "water" ? toHex(mix([48, 214, 253], [27, 65, 171], clamp((y - 18) / 19, 0, 1))) : toHex(c);
      ctx.fillRect(i % thumb.width, y, 1, 1);
    });
    button.dataset.scene = scene.id;
    button.append(thumb, scene.name);
    button.title = scene.tip;
    button.onclick = () => loadScene(scene);
    container.append(button);
  }
}

function setupStarters() {
  sceneChoices(document.getElementById("starterChoices"));
  document.getElementById("scenesButton").onclick = () => {
    const body = openModal("Starter scenes", '<p>Choose a scene to explore. Undo restores your current drawing.</p><div class="sceneChoices"></div>');
    sceneChoices(body.querySelector(".sceneChoices"));
  };
}
