"use strict";

// Missions set up Ember Falls with a goal and a limited supply. The rules here
// only read and change the board, so they run the same in the game and in tests.
const TICKS = 36; // simulation steps per second
const LAKE = { left: 101, right: 211 };
const LADDER = 209;
const HUT = { left: 86, right: 93, top: SKY + 70 };
// The second crack opens soon after the first is plugged, or after a while anyway.
const VENTS = [
  { x: 213, top: SKY + 73, bottom: SKY + 74 },
  { x: 77, top: SKY + 71, bottom: SKY + 72 },
];
const TOWER_TOP = SKY + 75;
const THAW_GOAL = 120;

const at = (x, y) => x + y * WORLD_WIDTH;
const isOpenCell = (type) => !type || type === "water";

// A column is covered once something solid lies between the air and the magma.
function isCovered(board, x) {
  for (let y = 0; y < board.terrain[x]; y++) {
    const type = board.cells[at(x, y)];
    if (type === "magma") return false;
    if (type && type !== "water" && type !== "ice") return true;
  }
  return true;
}
function countCells(board, type) {
  let total = 0;
  for (const cell of board.cells) if (cell === type) total++;
  return total;
}
function pourLava(board, i) {
  board.cells[i] = "magma";
  board.temperature[i] = elements.magma.temp;
}
function emptyReservoir(board) {
  for (let i = 0; i < board.cells.length; i++) if (board.cells[i] === "water") board.cells[i] = null;
}

// The traveler walks right without stopping, steps up small ledges and drops
// down others. Only solid ground keeps them out of the lava.
function walk(board, hiker) {
  const { cells, terrain } = board;
  const below = cells[at(hiker.x, hiker.y + 1)];
  if (below === "magma" || cells[at(hiker.x, hiker.y)] === "magma") return false;
  if (hiker.y + 1 < terrain[hiker.x] && isOpenCell(below)) {
    hiker.y++;
    return true;
  }
  if (hiker.wait > 0) {
    hiker.wait--;
    return true;
  }
  if (++hiker.pace < 5) return true;
  hiker.pace = 0;
  for (let climb = 0; climb <= 3; climb++) {
    const y = hiker.y - climb;
    if (y >= terrain[hiker.x + 1] || !isOpenCell(cells[at(hiker.x + 1, y)])) continue;
    hiker.x++;
    hiker.y = y;
    hiker.step = !hiker.step;
    break;
  }
  return true;
}

// A bubble of lava swells for a moment, then melts a hole in the crust.
function burst(board, x) {
  for (let column = x - 2; column <= x + 2; column++) {
    for (let y = 0; y < board.terrain[column]; y++) {
      const i = at(column, y);
      if (!board.cells[i] || board.cells[i] === "water") continue;
      if (board.cells[i] === "magma") break;
      board.cells[i] = y < MAGMA_LEVEL ? null : "magma";
      board.temperature[i] = y < MAGMA_LEVEL ? 0 : elements.magma.temp;
    }
  }
}

// Each mission's step returns how close it is, from 0 to 1, or a reason it was
// lost. The goal must hold for a moment, one second unless the mission says.
// Stars reward using fewer grains: at most the first number for three stars,
// the second for two.
const worldMissions = [
  {
    id: "cap",
    name: "Cap the lake",
    goal: "Cover all the lava with stone",
    tip: "Open the dam, then pour water where lava still shows.",
    supply: { water: 120 },
    stars: [60, 90],
    dam: true,
    step(board) {
      let covered = 0;
      for (let x = LAKE.left; x <= LAKE.right; x++) if (isCovered(board, x)) covered++;
      return covered / (LAKE.right - LAKE.left + 1);
    },
  },
  {
    id: "thaw",
    name: "The big thaw",
    goal: `Melt the ice until the reservoir holds ${THAW_GOAL} water`,
    tip: "A little magma goes a long way. Too much boils the water off.",
    supply: { magma: 60 },
    stars: [22, 35],
    setup(board) {
      for (let i = 0; i < board.cells.length; i++) if (board.cells[i] === "water") board.cells[i] = "ice";
    },
    step: (board) => countCells(board, "water") / THAW_GOAL,
    status: (state, progress) => `${Math.round(progress * THAW_GOAL)} / ${THAW_GOAL} water`,
  },
  {
    id: "tower",
    name: "Sandstone tower",
    goal: "Raise a sandstone tower to the flag",
    tip: "Drop sand slowly on one spot. Each layer must bake before the next.",
    supply: { sand: 80 },
    stars: [68, 75],
    brush: 0,
    step(board) {
      let top = MAGMA_LEVEL;
      for (let x = LAKE.left; x <= LAKE.right; x++) {
        for (let y = TOWER_TOP; y < top; y++) if (board.cells[at(x, y)] === "sandstone") top = y;
      }
      return (MAGMA_LEVEL - top) / (MAGMA_LEVEL - TOWER_TOP);
    },
  },
  {
    id: "vent",
    name: "Plug the vents",
    goal: "Seal both lava vents before the hut burns",
    tip: "Sand bakes into a plug and water turns lava to stone. Watch for the second crack.",
    supply: { sand: 60, water: 60 },
    stars: [40, 60],
    hold: 1,
    setup(board, state) {
      for (let x = HUT.left; x <= HUT.right; x++) {
        for (let y = HUT.top; y < board.terrain[x]; y++) board.cells[at(x, y)] = "hut";
      }
      Object.assign(state, { open: 1, quiet: 0, warning: 0, clock: 0 });
    },
    step(board, state) {
      state.quiet++;
      state.clock++;
      // A vent burns through whatever lands in it. Only a plug that leaves the
      // lava nowhere to go will stop the flow.
      for (const vent of VENTS.slice(0, state.open)) {
        for (let y = vent.top; y <= vent.bottom; y++) {
          const i = at(vent.x, y);
          if (isOpenCell(board.cells[i])) state.quiet = 0;
          if (board.cells[i] !== "magma") pourLava(board, i);
        }
      }
      for (const doorstep of [HUT.left - 1, HUT.right + 1]) {
        for (let y = HUT.top; y < board.terrain[doorstep]; y++) {
          if (board.cells[at(doorstep, y)] === "magma") return "The lava reached the hut.";
        }
      }
      const sealed = Math.min(1, state.quiet / (3 * TICKS));
      if (state.open === VENTS.length) return (1 + sealed) / 2;
      if (state.warning && --state.warning === 0) {
        state.open++;
        state.quiet = 0;
      } else if (!state.warning && (sealed === 1 || state.clock >= 16 * TICKS)) state.warning = 8 * TICKS;
      return sealed / 2;
    },
    status(state) {
      if (state.warning) return `Second crack opens in ${Math.ceil(state.warning / TICKS)}s`;
      if (state.quiet < 6) return state.open === 1 ? "Lava is flowing" : "The second vent is open!";
      return "Holding…";
    },
  },
  {
    id: "cross",
    name: "Safe crossing",
    goal: "Get the traveler across the lake",
    tip: "They won't wait. Build ahead of them, and patch the holes lava bursts leave.",
    supply: { ice: 100, sand: 120 },
    stars: [160, 190],
    hold: 1,
    setup(board, state) {
      emptyReservoir(board);
      board.openDam();
      state.hiker = { x: 82, y: board.terrain[82] - 1, wait: 8 * TICKS, pace: 0, step: false };
      state.bubble = null;
      state.nextBurst = 14 * TICKS;
    },
    step(board, state) {
      const { hiker } = state;
      if (!walk(board, hiker)) return "The traveler fell into the lava.";
      if (state.bubble && --state.bubble.time <= 0) {
        burst(board, state.bubble.x);
        state.bubble = null;
      }
      if (--state.nextBurst <= 0) {
        const x = Math.max(LAKE.left + 6, hiker.x + randInt(26, 40));
        if (x < LAKE.right - 8) state.bubble = { x, time: 1.2 * TICKS };
        state.nextBurst = 3 * TICKS;
      }
      return (hiker.x - 82) / (LADDER - 82);
    },
    status: ({ hiker }, progress) =>
      hiker.wait ? `Setting off in ${Math.ceil(hiker.wait / TICKS)}s` : `${Math.floor(progress * 100)}% across`,
  },
];

function startMission(mission, board) {
  board.reset();
  const run = { mission, used: 0, left: { ...mission.supply }, state: {}, progress: 0, held: 0, best: 0, idle: 0, result: null, reason: "" };
  mission.setup?.(board, run.state);

  // Use up supplies only for grains that found a free cell.
  run.paint = (x, y, material, radius, limit = Infinity) => {
    if (!run.left[material]) return 0;
    const placed = board.paint(x, y, material, radius, Math.min(limit, run.left[material]));
    run.left[material] -= placed;
    run.used += placed;
    return placed;
  };
  run.step = () => {
    if (run.result) return;
    const outcome = mission.step(board, run.state);
    if (typeof outcome === "string") {
      run.result = "lost";
      run.reason = outcome;
      return;
    }
    run.progress = clamp(outcome, 0, 1);
    run.held = run.progress === 1 ? run.held + 1 : 0;
    if (run.held >= (mission.hold ?? TICKS)) run.result = "won";
    // With nothing left to pour, stop once the board has settled.
    run.idle = run.progress > run.best ? 0 : run.idle + 1;
    run.best = Math.max(run.best, run.progress);
    if (!run.result && run.idle > 10 * TICKS && Object.values(run.left).every((left) => !left)) {
      run.result = "lost";
      run.reason = "You ran out of supplies.";
    }
  };
  run.stars = () => (run.result !== "won" ? 0 : run.used <= mission.stars[0] ? 3 : run.used <= mission.stars[1] ? 2 : 1);
  run.status = () => mission.status?.(run.state, run.progress) ?? `${Math.floor(run.progress * 100)}%`;
  run.snapshot = () => structuredClone({
    used: run.used, left: run.left, state: run.state, progress: run.progress, held: run.held,
    best: run.best, idle: run.idle, result: run.result, reason: run.reason,
  });
  run.restore = (saved) => Object.assign(run, structuredClone(saved));
  return run;
}
