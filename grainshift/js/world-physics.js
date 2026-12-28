"use strict";

// The upper sky is visible on taller screens. Terrain coordinates use the
// same bottom edge at every aspect ratio, so resizing never resets the scene.
const WORLD_WIDTH = 240;
const WORLD_HEIGHT = 160;
const SKY = 48;
const DAM = { left: 69, right: 76, top: SKY + 44, bottom: SKY + 64 };
const WATER_LEVEL = SKY + 49;
const MAGMA_LEVEL = SKY + 84;
// Structures stay put and cannot be erased. Loose material piles up on them.
const isFixed = (type) => type === "gate" || type === "hut";

function worldTerrain() {
  const profile = [
    [0, 39],
    [9, 42],
    [17, 42],
    [21, 46],
    [25, 57],
    [32, 62],
    [50, 64],
    [76, 64],
    [77, 74],
    [84, 76],
    [89, 79],
    [95, 79],
    [104, 89],
    [117, 98],
    [131, 100],
    [148, 104],
    [162, 103],
    [183, 102],
    [193, 99],
    [204, 95],
    [211, 88],
    [214, 72],
    [220, 70],
    [224, 62],
    [231, 61],
    [235, 57],
    [240, 57],
  ];
  return Array.from({ length: WORLD_WIDTH }, (_, x) => SKY + Math.floor(ridgeHeight(profile, x)));
}

function ridgeHeight(points, x) {
  for (let i = 1; i < points.length; i++) {
    const [left, start] = points[i - 1],
      [right, end] = points[i];
    if (x <= right) return start + ((end - start) * (x - left)) / (right - left);
  }
  return points[points.length - 1][1];
}

// Drawn particles use the Playground's densities and contact reactions.
// The world has its own board and gravity rules, independent of free play.
function createEmberFalls(onReaction, onSteam = () => {}) {
  const width = WORLD_WIDTH,
    height = WORLD_HEIGHT;
  const terrain = worldTerrain();
  const cells = new Array(width * height);
  const moved = new Uint8Array(cells.length);
  // Zero marks non-mineral cells. Temperature travels with each grain as it falls.
  const temperature = new Float32Array(cells.length);
  const ambient = 20;
  const sinterPoint = 700;
  const vapor = [];
  const board = { terrain, cells, temperature, vapor, reset, openDam, paint, step, snapshot, restore };

  function reset() {
    board.opened = false;
    board.time = 0;
    cells.fill(null);
    temperature.fill(0);
    vapor.length = 0;
    for (let x = 0; x < width; x++) {
      for (let y = terrain[x]; y < height; y++) cells[x + y * width] = "border";
      if (x < DAM.left) {
        for (let y = WATER_LEVEL; y < terrain[x]; y++) cells[x + y * width] = "water";
      } else if (x <= DAM.right) {
        for (let y = DAM.top; y < DAM.bottom; y++) cells[x + y * width] = "gate";
      } else {
        for (let y = MAGMA_LEVEL; y < terrain[x]; y++) {
          cells[x + y * width] = "magma";
          temperature[x + y * width] = elements.magma.temp;
        }
      }
    }
  }

  function snapshot() {
    return { cells: cells.slice(), temperature: temperature.slice(), time: board.time, opened: board.opened };
  }

  function restore(state) {
    board.opened = state.opened;
    board.time = state.time;
    temperature.set(state.temperature);
    vapor.length = 0;
    for (let i = 0; i < cells.length; i++) cells[i] = state.cells[i];
  }

  function openDam() {
    if (board.opened) return;
    for (let y = DAM.top; y < DAM.bottom; y++) {
      cells.fill(null, y * width + DAM.left, y * width + DAM.right + 1);
    }
    board.opened = true;
  }

  // Returns how many cells changed. A limit spreads a few grains over the brush.
  function paint(cx, cy, material, radius, limit = Infinity) {
    const erase = material === "erase";
    const spots = [];
    for (let x = Math.max(0, cx - radius); x <= Math.min(width - 1, cx + radius); x++) {
      for (let y = Math.max(0, cy - radius); y <= Math.min(terrain[x] - 1, cy + radius); y++) {
        if ((x - cx) ** 2 + (y - cy) ** 2 > radius ** 2) continue;
        const i = x + y * width;
        if (erase ? cells[i] && !isFixed(cells[i]) : !cells[i]) spots.push(i);
      }
    }
    if (spots.length > limit) shuffle(spots).length = limit;
    for (const i of spots) {
      cells[i] = erase ? null : material;
      if (erase) temperature[i] = 0;
      else if (material === "magma") temperature[i] = elements.magma.temp;
      else if (material === "rock" || material === "sand") temperature[i] = ambient;
    }
    return spots.length;
  }

  function swap(i, dest) {
    const previous = cells[dest];
    const previousHeat = temperature[dest];
    cells[dest] = cells[i];
    cells[i] = previous;
    temperature[dest] = temperature[i];
    temperature[i] = previousHeat;
    moved[dest] = 1;
    moved[i] = 1;
  }

  // Exchange heat once per edge. A small handful draws heat from the whole
  // pool, while a deep cold pile can solidify the magma beneath it.
  function exchange(i, neighbor) {
    if (!temperature[neighbor]) return;
    const molten = cells[i] === "magma" && cells[neighbor] === "magma";
    const transfer = (temperature[neighbor] - temperature[i]) * (molten ? 0.28 : 0.19);
    temperature[i] += transfer;
    temperature[neighbor] -= transfer;
  }

  function updateMineral(i) {
    const type = cells[i];
    const temp = temperature[i];
    if (type === "magma" && temp <= elements.magma.tempLow) {
      cells[i] = "basalt";
    } else if (type === "rock" && temp >= elements.rock.tempHigh) {
      cells[i] = elements.rock.stateHigh;
      onReaction("magma", "rock");
    } else if (type === "sand" && temp >= sinterPoint) {
      // Sintering binds the grains below the temperature needed to make glass.
      cells[i] = "sandstone";
      onReaction("magma", "sand");
    } else if (type === "wet_sand" && temp >= elements.water.tempHigh) {
      cells[i] = "sand";
      temperature[i] = Math.max(ambient, temp - elements.water.tempHigh);
      emitSteam(i);
    }
  }

  function emitSteam(i) {
    onSteam();
    if (vapor.length < 160) {
      vapor.push({ x: i % width, y: Math.floor(i / width), drift: rand() * 0.4 - 0.14, age: 0, life: randInt(22, 55) });
    }
  }

  function contact(i, neighbor) {
    const other = cells[neighbor];
    const material = cells[i];
    if (other !== "magma" && temperature[neighbor] >= elements.water.tempHigh) {
      // Stagger boiling across the surface and let each drop cool the crust.
      if (rand() * 12000 >= temperature[neighbor]) return false;
      temperature[neighbor] = Math.max(ambient, temperature[neighbor] - elements.water.tempHigh);
      if (material === "ice") cells[i] = "water";
      else {
        cells[i] = null;
        emitSteam(i);
      }
      return true;
    }
    if (other !== "magma" && !(other === "sand" && material === "water")) return false;
    const reaction = elements[other].reactions[material];
    cells[i] = null;
    if (reaction.elem2 === "steam") {
      // Quenching forms a basalt crust, distinct from loose brush rock.
      cells[neighbor] = "basalt";
      temperature[neighbor] = elements.magma.tempLow;
      emitSteam(i);
    } else cells[neighbor] = reaction.elem1;
    onReaction(other, material);
    return true;
  }

  function canSink(material, below) {
    if (!below) return true;
    if (below === "ice") return material === "water";
    if (material === "basalt" && below === "magma") return false;
    if (below !== "water" && below !== "magma") return false;
    return elements[material].density > elements[below].density;
  }

  function move(x, i) {
    const type = cells[i];
    const down = i + width;
    if (type === "water" || type === "ice") {
      if (contact(i, down) || contact(i, i - width)) return;
      if (x > 0 && contact(i, i - 1)) return;
      if (x + 1 < width && contact(i, i + 1)) return;
    }
    if (canSink(type, cells[down])) {
      swap(i, down);
      return;
    }
    // Fused and wet sand settle vertically, without loose grains sliding off.
    if (elements[type].behavior === "STURDY" || type === "sandstone" || (type === "magma" && rand() < 0.68)) return;
    const direction = rand() < 0.5 ? 1 : -1;
    for (const offset of [direction, -direction]) {
      if (x + offset < 0 || x + offset >= width) continue;
      if (canSink(type, cells[down + offset])) {
        swap(i, down + offset);
        return;
      }
    }
    if (type !== "water" && type !== "magma") return;
    const reach = type === "water" ? 4 : 1;
    for (const offset of [direction, -direction]) {
      let distance = 0;
      for (let n = 1; n <= reach; n++) {
        const dx = n * offset;
        if (x + dx < 0 || x + dx >= width || cells[i + dx]) break;
        distance = dx;
        if (!cells[down + dx]) break;
      }
      if (distance) {
        swap(i, i + distance);
        return;
      }
    }
  }

  function step() {
    board.time++;
    moved.fill(0);
    for (let i = 0; i < cells.length; i++) {
      if (!temperature[i]) continue;
      if (i % width !== width - 1) exchange(i, i + 1);
      exchange(i, i + width);
      updateMineral(i);
    }
    // Sweep upward, alternating direction to avoid a permanent sideways bias.
    for (let y = height - 2; y >= 0; y--) {
      const forward = rand() < 0.5;
      for (let column = 0; column < width; column++) {
        const x = forward ? column : width - 1 - column;
        if (y >= terrain[x]) continue;
        const i = y * width + x;
        if (!moved[i] && cells[i] && !isFixed(cells[i])) move(x, i);
      }
    }
    for (let i = vapor.length - 1; i >= 0; i--) {
      const puff = vapor[i];
      puff.age++;
      puff.y -= 0.64 + (0.34 * puff.age) / puff.life;
      puff.x += puff.drift + Math.sin((puff.y + puff.age * 0.1) * 0.28) * 0.38;
      if (puff.age >= puff.life) vapor.splice(i, 1);
    }
  }

  reset();
  return board;
}
