"use strict";

// Ember Falls is painted once at simulation resolution. The particles,
// reflected light and steam are composited over it on each game tick.
function createWorldRenderer(canvas, board) {
  const width = WORLD_WIDTH,
    height = WORLD_HEIGHT;
  const ctx = canvas.getContext("2d", { alpha: false });
  const terrain = board.terrain.map((y) => y - SKY);
  const { left: gateLeft, top: gateTop, bottom: gateBase } = DAM;
  const cells = board.cells;
  const index = (x, y) => x + y * width;
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const landscape = document.createElement("canvas");
  landscape.width = width;
  landscape.height = height;
  const background = landscape.getContext("2d");

  const floor = Math.floor;
  let seed = 501;
  function noise() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  function rect(c, x, y, w, h, color) {
    c.fillStyle = color;
    c.fillRect(floor(x), floor(y), floor(w), floor(h));
  }
  function disc(c, x, y, r, color) {
    for (let row = -r; row <= r; row++) {
      const reach = Math.round(Math.sqrt(r * r - row * row));
      rect(c, x - reach, y + row, reach * 2 + 1, 1, color);
    }
  }

  function wordmark() {
    const logo = document.getElementById("brand").getContext("2d");
    const ink = "#f7f7ff",
      gold = "#ffcf6b";
    const glyphs = [
      [15, 24, 24, 27, 25, 25, 15],
      [30, 25, 25, 30, 28, 26, 25],
      [14, 27, 27, 31, 27, 27, 27],
      [31, 14, 14, 14, 14, 14, 31],
      [25, 29, 29, 31, 27, 27, 25],
      [15, 24, 24, 14, 3, 3, 30],
      [27, 27, 27, 31, 27, 27, 27],
      [31, 14, 14, 14, 14, 14, 31],
      [31, 24, 24, 30, 24, 24, 24],
      [31, 31, 14, 14, 14, 14, 14],
    ];
    logo.clearRect(0, 0, 88, 11);
    [
      [4, 0, 3, 2],
      [10, 0, 2, 2],
      [7, 3, 2, 2],
      [2, 4, 2, 2],
      [5, 6, 5, 1],
      [3, 7, 9, 2],
      [0, 9, 15, 2],
    ].forEach(([x, y, w, h]) => rect(logo, x, y, w, h, gold));
    glyphs.forEach((rows, i) =>
      rows.forEach((bits, y) => {
        for (let x = 0; x < 5; x++) if (bits & (16 >> x)) rect(logo, 20 + i * 7 + x, y + 2, 1, 1, ink);
      }),
    );
  }
  wordmark();

  const textures = {
    water: ["#93fcfc", "#2ed0ef", "#1984e6", "#235ed2", "#24369d"],
    sand: ["#fff0b1", "#ffd278", "#f2b251", "#d79040", "#ba672a"],
    magma: ["#fff584", "#ffd02d", "#ff8120", "#f34218", "#be2330"],
    ice: ["#f6ffff", "#c5fffb", "#99eaff", "#79cbff", "#57a4e1"],
    rock: ["#bfc2d8", "#9a9fb8", "#8485a5", "#686b8b", "#4c5071"],
    basalt: ["#776381", "#493d58", "#41364e", "#393348", "#292437"],
    sandstone: ["#f6c785", "#cf8957", "#ac6846", "#9d593a", "#783f33"],
    wet_sand: ["#b59857", "#ad8642", "#9d6c37", "#815535", "#634031"],
  };
  const bakedSand = ["#f49d48", "#d86d36", "#b9512d", "#a54436", "#813329"];
  const fusedSand = ["#ffdb9a", "#ffad71", "#e97352", "#cf5449", "#b63c3b"];
  const warmStone = ["#d97b67", "#ae5955", "#934441", "#72343b", "#643038"];
  const hotStone = ["#ffce61", "#ff963b", "#fa642d", "#ed4222", "#c5352e"];
  const brushes = document.querySelectorAll(".world-brushes canvas");
  brushes.forEach((swatchCanvas) => {
    const type = swatchCanvas.parentElement.dataset.material;
    const swatch = swatchCanvas.getContext("2d");
    for (let x = 0; x < 14; x++)
      for (let y = 0; y < 14; y++) {
        let shade = Math.min(4, floor(y / 5 + noise() * 2.2));
        if (type === "water" && (y === 1 || (y === 5 && x < 8))) shade = 0;
        if (type === "ice" && (x + y) % 8 < 2) shade = 0;
        if (type === "magma" && Math.sin(x * 0.8 + y * 0.3) * 3 + y < 5) shade = floor(noise() * 2);
        rect(swatch, x, y, 1, 1, textures[type][shade]);
      }
  });

  function pine(x, y, size, shadow, lit) {
    const trunk = Math.max(1, floor(size / 13));
    rect(background, x, y - size, trunk, size, shadow);
    for (let h = 1; h < size * 0.92; h++) {
      const branch = h / (size * 0.92);
      const reach = floor((0.7 + branch * size * 0.22) * (0.5 + ((branch * 4) % 1) * 0.65));
      const left = reach + (noise() > 0.74 ? 1 : 0);
      const right = reach + (noise() > 0.85 ? 1 : 0);
      rect(background, x - left, y - size + h, left + right + 1, 1, shadow);
      if (lit && noise() > 0.4)
        rect(background, x + right - floor(reach * 0.4), y - size + h, 1 + floor(reach * 0.4), 1, lit);
    }
  }
  function ridge(points, shade, lit, trees = 0) {
    let shift = 0;
    for (let x = 0; x < width; x++) {
      shift = shift * 0.8 + noise() * 1.9 - 0.95;
      const y = floor(ridgeHeight(points, x) + shift);
      const slope = ridgeHeight(points, x + 2) - ridgeHeight(points, x);
      rect(background, x, y, 1, height - y, shade);
      if (lit && slope > 0 === x < 153) {
        const size = Math.max(1, floor(2 + noise() * 2 + Math.sin(x * 0.45) * 1.7));
        rect(background, x, y, 1, size, lit);
        if (noise() > 0.7) rect(background, x, y + size + 1, 1, 1, lit);
      }
      if (trees && noise() > 0.52) pine(x, y + 1, 2 + floor(noise() * trees), shade);
    }
  }
  function drawTerrain() {
    const bg = background;
    bg.translate(0, SKY);
    const night = bg.createLinearGradient(0, -SKY, 0, 1);
    night.addColorStop(0, "#0e1430");
    night.addColorStop(1, "#242254");
    rect(bg, 0, -SKY, width, SKY, night);
    for (let i = 0; i < 140; i++)
      rect(bg, noise() * width, -SKY + noise() * SKY, 1, 1, noise() > 0.8 ? "#f5dace" : "#817eba");
    const sky = bg.createLinearGradient(0, 0, 0, 77);
    ["#242254", "#544285", "#b7609c", "#ff886b", "#ffd58a", "#ffe9b3"].forEach((color, i) =>
      sky.addColorStop(i / 5, color),
    );
    rect(bg, 0, 0, width, height, sky);
    const sunset = bg.createRadialGradient(154, 35, 10, 154, 35, 52);
    sunset.addColorStop(0, "#ffbb65ad");
    sunset.addColorStop(1, "#ff8a4500");
    rect(bg, 0, 0, width, 84, sunset);
    for (let i = 0; i < 85; i++) {
      const x = floor(noise() * width),
        y = floor(noise() * 26);
      rect(bg, x, y, 1, 1, noise() > 0.76 ? "#ffe4c3" : "#b6a8ea8a");
      if (i % 18 === 1) {
        rect(bg, x - 1, y, 3, 1, "#fff3ce9e");
        rect(bg, x, y - 1, 1, 3, "#fff3ce9e");
      }
    }
    disc(bg, 154, 35, 13, "#fff4b0");
    for (const [x, y, length] of [
      [-3, 13, 42],
      [19, 16, 32],
      [43, 10, 16],
      [81, 27, 36],
      [99, 22, 27],
      [129, 39, 25],
      [155, 43, 44],
      [174, 17, 29],
      [197, 14, 45],
      [187, 21, 47],
      [5, 26, 40],
      [116, 32, 19],
    ]) {
      for (let a = 0; a < length; a++) {
        const thick = floor(Math.max(0, Math.sin((a / length) * Math.PI) * 3 + Math.sin(a * 0.34) + noise() * 0.7));
        rect(bg, x + a, y - thick, 1, thick, "#ee96ac66");
      }
      rect(bg, x, y, length, 1, "#ffb59799");
      rect(bg, x + length * 0.4, y + 2, length * 0.75, 1, "#ffbb9980");
    }
    ridge(
      [
        [0, 37],
        [28, 21],
        [44, 35],
        [57, 28],
        [85, 45],
        [111, 30],
        [129, 47],
        [143, 42],
        [151, 48],
        [167, 39],
        [182, 47],
        [204, 29],
        [223, 43],
        [240, 30],
      ],
      "#bd5c82",
      "#f79a85",
    );
    ridge(
      [
        [0, 28],
        [24, 46],
        [38, 36],
        [61, 53],
        [88, 40],
        [100, 49],
        [118, 43],
        [141, 59],
        [172, 49],
        [195, 34],
        [203, 39],
        [228, 23],
        [240, 37],
      ],
      "#804479",
      "#c86588",
    );
    ridge(
      [
        [0, 25],
        [18, 36],
        [44, 47],
        [71, 59],
        [97, 51],
        [109, 59],
        [122, 57],
        [146, 68],
        [178, 55],
        [197, 50],
        [225, 41],
        [240, 30],
      ],
      "#503568",
      null,
      3,
    );
    ridge(
      [
        [0, 43],
        [28, 38],
        [49, 53],
        [89, 59],
        [127, 71],
        [145, 77],
        [171, 65],
        [189, 68],
        [208, 56],
        [240, 49],
      ],
      "#392e59",
      null,
      7,
    );
    ridge(
      [
        [0, 34],
        [33, 50],
        [58, 58],
        [81, 65],
        [131, 84],
        [155, 89],
        [186, 78],
        [215, 66],
        [240, 46],
      ],
      "#262642",
      null,
      10,
    );
    for (const [x, y] of [
      [119, 22],
      [126, 19],
      [129, 25],
      [179, 32],
      [183, 29],
    ]) {
      rect(bg, x, y, 2, 1, "#58345b");
      rect(bg, x + 2, y + 1, 1, 1, "#58345b");
      rect(bg, x + 3, y, 2, 1, "#58345b");
    }

    for (let x = 0; x < width; x++) {
      if ((x < 25 || x > 213) && noise() > 0.73) pine(x, terrain[x] + 1, 6 + floor(noise() * 16), "#172540", "#2e5660");
    }
    for (const [x, size] of [
      [1, 37],
      [7, 22],
      [13, 31],
      [20, 17],
      [216, 17],
      [221, 26],
      [229, 43],
      [235, 31],
      [239, 37],
    ]) {
      pine(x, terrain[x] + 2, size, "#121e39", "#24716d");
    }
    for (let x = 0; x < width; x++) {
      const top = terrain[x];
      const grass = top < 49 || x > 213;
      const fissure = Math.sin(x * 0.39) + Math.cos(x * 0.12) + noise() * 0.4;
      for (let y = top; y < height; y++) {
        const depth = y - top;
        const grain = Math.sin(x * 0.165 + y * 0.09) + Math.cos(y * 0.45 + x * 0.11) + noise() * 0.95;
        let shade = grain > 1.95 ? "#282440" : grain > 1.5 ? "#201f39" : grain > 0.3 ? "#191a32" : "#14162a";
        if (depth < 7 + fissure * 2) shade = grain > 1 ? "#403152" : "#2f2846";
        if (depth < 3 + fissure) shade = noise() > 0.4 ? "#584266" : "#493657";
        if (depth === 0) shade = "#9a6378";
        if (!grass && x > 97 && y > 82 && depth < 5 + fissure)
          shade = depth < 1 ? "#ff8640" : depth < 3 ? "#9f3d48" : "#552839";
        if (grass && depth < 4 + noise() * 2)
          shade = depth === 0 ? "#d4df76" : depth < 2 ? "#60bb72" : depth < 3 ? "#368465" : "#224956";
        rect(bg, x, y, 1, 1, shade);
      }
      if (grass && noise() > 0.36) {
        const blade = 1 + floor(noise() * 3);
        rect(bg, x, top - blade, 1, blade, noise() > 0.47 ? "#72ca73" : "#50a86d");
        if (noise() > 0.68) rect(bg, x, top - blade, 1, 1, noise() > 0.5 ? "#ffd376" : "#ff8b82");
      }
    }
    for (let i = 0; i < 180; i++) {
      const x = floor(noise() * width);
      const y = terrain[x] + 5 + floor(noise() * 41);
      rect(bg, x, y, 1 + noise() * 4, 1, noise() > 0.5 ? "#100f2566" : "#70516b40");
    }
  }

  drawTerrain();
  function glow(x, y, radius, inner, outer) {
    const light = ctx.createRadialGradient(x, y, 0, x, y, radius);
    light.addColorStop(0, inner);
    light.addColorStop(1, outer);
    rect(ctx, x - radius, y - radius, 2 * radius, 2 * radius, light);
  }
  function gate() {
    const x = gateLeft;
    rect(ctx, x - 1, gateTop - 1, 10, 21, "#2e2032");
    rect(ctx, x, gateTop, 8, 20, "#814038");
    for (let y = gateTop + 1; y < gateBase; y += 4) {
      rect(ctx, x, y, 8, 1, "#e79048");
      rect(ctx, x, y + 1, 8, 1, "#b65e3b");
      rect(ctx, x, y + 2, 8, 1, "#432139");
    }
    for (let xx of [x, x + 6]) {
      rect(ctx, xx, gateTop - 1, 2, 21, "#532e38");
      rect(ctx, xx, gateTop - 1, 1, 21, "#ffad52");
      for (let y = gateTop - 1; y < gateBase; y += 5) rect(ctx, xx, y, 2, 1, "#ffe18c");
    }
    rect(ctx, x - 1, gateTop - 2, 10, 1, "#ffda78");
    rect(ctx, x - 1, gateTop - 1, 10, 1, "#d78538");
  }

  // ---------- mission scenery ----------
  const surface = (x) => {
    let y = 0;
    while (y < board.terrain[x] && isOpenCell(cells[index(x, y)])) y++;
    return y;
  };
  function hut() {
    const { left, right, top } = HUT;
    for (let x = left; x <= right; x++) rect(ctx, x, top + 3, 1, board.terrain[x] - top - 3, x % 3 ? "#8d5240" : "#6d3a37");
    for (let row = 0; row < 4; row++) {
      rect(ctx, left + 2 - row, top + row, right - left - 3 + row * 2, 1, row % 2 ? "#c8543f" : "#e87850");
    }
    rect(ctx, left + 1, top + 5, 2, 2, "#ffe08a");
    rect(ctx, right - 2, top + 5, 2, board.terrain[right] - top - 5, "#3d2230");
  }
  function crack({ x, top, bottom }, heat) {
    const side = x < 100 ? -1 : 1;
    for (let i = 1; i <= 5; i++) {
      const y = floor((top + bottom) / 2 + Math.sin(i * 2.3) * 1.4);
      rect(ctx, x + side * i, y - 1, 1, 4 - floor(i / 2), "#170d1c");
      if (heat > 0.1) rect(ctx, x + side * i, y, 1, heat > 0.6 && i < 4 ? 2 : 1, heat > 0.6 ? "#ffd02d" : "#f34218");
    }
    if (heat > 0.1) glow(x, (top + bottom) / 2, 14, `rgba(255, 120, 30, ${heat * 0.5})`, "rgba(255, 80, 0, 0)");
  }
  function flag(x, y) {
    rect(ctx, x, y, 1, 7, "#f7f7ff");
    rect(ctx, x + 1, y, 4, 1, "#ffcf6b");
    rect(ctx, x + 1, y + 1, 3, 1, "#ffcf6b");
    rect(ctx, x + 1, y + 2, 2, 1, "#e79048");
  }
  function ladder() {
    for (let y = SKY + 72; y < SKY + 88; y++) {
      rect(ctx, LADDER + 2, y, 1, 1, "#c98750");
      rect(ctx, LADDER + 5, y, 1, 1, "#c98750");
      if (y % 3 === 0) rect(ctx, LADDER + 2, y, 4, 1, "#ffce8a");
    }
    flag(LADDER + 7, SKY + 64);
  }
  function traveler({ x, y, step }) {
    rect(ctx, x - 1, y - 6, 3, 1, "#ffcf6b");
    rect(ctx, x, y - 7, 1, 1, "#ffcf6b");
    rect(ctx, x, y - 5, 1, 1, "#ffd9b8");
    rect(ctx, x, y - 4, 1, 3, "#3fd0c0");
    rect(ctx, x + 1, y - 4, 1, 2, "#2a9d99");
    rect(ctx, x - 1, y - 4, 1, 2, "#b0563c");
    rect(ctx, x - (step ? 1 : 0), y - 1, 1, 2, "#e9ecff");
    rect(ctx, x + (step ? 1 : 0), y - 1, 1, 2, "#a9b0d8");
  }
  // The crust is thin, so point out where the lava is still bare.
  function bareLava(time) {
    const y = MAGMA_LEVEL - 4 - (floor(time / 12) % 2);
    for (let x = LAKE.left; x <= LAKE.right; x++) if (!isCovered(board, x)) rect(ctx, x, y, 1, 1, "#ffe26a");
  }
  function drawMission({ mission, state }, time) {
    if (mission.id === "vent") {
      hut();
      const pulse = 0.55 + 0.45 * Math.sin(time * 0.3);
      VENTS.forEach((vent, i) => crack(vent, i < state.open ? 1 : state.warning ? pulse : 0));
    } else if (mission.id === "tower") {
      for (let x = LAKE.left + 6; x < LAKE.right - 6; x += 5) rect(ctx, x, TOWER_TOP, 3, 1, "#ffe9b3b0");
      flag(LAKE.right - 8, TOWER_TOP - 6);
    } else if (mission.id === "cap") bareLava(time);
    else if (mission.id === "cross") {
      bareLava(time);
      ladder();
      if (state.bubble) {
        const { x, time: left } = state.bubble;
        const y = surface(x);
        const size = 1 + Math.round(2 * (1 - left / (1.2 * TICKS)));
        glow(x, y, 14, "#ffb03da0", "#ff490000");
        disc(ctx, x, y, size, "#ff8120");
        disc(ctx, x, y, size - 1, "#ffe26a");
      }
      traveler(state.hiker);
    }
  }

  function render(run) {
    ctx.drawImage(landscape, 0, 0);
    const time = reduceMotion.matches ? 0 : board.time;
    const lights = [];
    for (let x = 0; x < width; x++) {
      let depth = 0;
      for (let y = 0; y < board.terrain[x]; y++) {
        const i = index(x, y),
          type = cells[i];
        if (!type || isFixed(type)) continue;
        let palette = textures[type];
        const above = cells[i - width];
        const temp = board.temperature[i];
        const grain = ((x * 149 + y * 53 + x * y * 13) % 91) / 91;
        let shade = floor(grain * 3) + 1;
        depth = type === above ? depth + 1 : 0;
        if (type === "water") {
          if (depth === 0) shade = 0;
          else if (depth === 1) shade = 1;
          else {
            const wave = Math.sin(x * 0.13 + time * 0.072 + y) * 0.55 + grain * 0.5;
            shade = clamp(floor(1.15 + depth * 0.18 + wave), 1, 4);
            if (grain > 0.96 && Math.sin(x * 0.42 + time * 0.08 + y * 0.5) > 0.65) shade = 1;
          }
        } else if (type === "magma") {
          const streak = Math.sin(y * 1.3 + Math.sin(x * 0.27) * 1.1 + x * 0.06 + time * 0.07);
          shade = clamp(floor(1.2 + depth * 0.17 + grain + streak), 1, 4);
          if ((grain < 0.08 && streak > 0.5) || depth === 1) shade = 1;
          if (!above) {
            shade = 0;
            if (x % 16 === 0) lights.push([x, y]);
            const age = (time + x * 17) % 60;
            const sparkY = floor(y - 1 - age * 0.24);
            if (x % 4 === 0 && age < 48 && !cells[index(x, sparkY)]) {
              rect(ctx, x + Math.sin(0.16 * age + x) * 1.2, sparkY, 1, 1, age < 23 ? "#ffc150" : "#ff8542b5");
            }
          }
        } else if (type === "ice") shade = (x + y) % 7 < 2 ? 0 : 1 + floor(grain * 3);
        else if (type === "rock" || type === "basalt") {
          if (temp >= 250) palette = warmStone;
          if (type === "rock" && temp >= 700) palette = hotStone;
          shade = above !== type ? 1 : Math.min(4, shade + 1);
        } else if (type === "sand" && temp >= 200) {
          palette = bakedSand;
        } else if (type === "sandstone") {
          if (temp >= 500) palette = fusedSand;
          if (above !== type) shade = 0;
          else if ((x + 2 * y) % 7 === 0) shade = 4;
        }
        rect(ctx, x, y, 1, 1, palette[shade]);
      }
    }
    if (!board.opened) gate();
    for (const [x, y] of lights) glow(x, y + 2, 21, "#ff68004d", "#ff490000");
    if (run) drawMission(run, time);
    for (const puff of board.vapor) {
      const ratio = puff.age / puff.life;
      ctx.globalAlpha = (1 - ratio) * 0.5;
      disc(ctx, puff.x, puff.y, 1 + floor(ratio * 4), "#f5f7ff");
      rect(ctx, puff.x - 1, puff.y - 1, 2, 1, "#ffffff");
    }
    ctx.globalAlpha = 1;
  }

  return render;
}
