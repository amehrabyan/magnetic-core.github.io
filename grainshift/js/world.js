"use strict";

(() => {
  const get = (id) => document.getElementById(id);
  const world = get("world");
  const canvas = get("worldCanvas");
  const outline = get("brushOutline");
  const journal = get("journal");
  const missionDialog = get("missions");
  const missionResult = get("missionResult");
  const dialogs = [journal, missionDialog, missionResult];
  const brushes = document.querySelectorAll("[data-material]");
  const board = createEmberFalls(recordReaction, hiss);
  const drawWorld = createWorldRenderer(canvas, board);
  // The mission being played, if any, and the free-play board to return to.
  let run = null,
    freePlay = null;
  const render = () => drawWorld(run);
  let material = "water",
    radius = 3;
  let drawing = null,
    paused = false;
  let sound = false,
    soundContext;
  const undo = [],
    redo = [];

  // Optional local preferences. Storage may be disabled when opened from a file.
  function read(key) {
    try {
      return localStorage.getItem("grainshift_" + key);
    } catch {
      return null;
    }
  }
  function remember(key, value) {
    try {
      localStorage.setItem("grainshift_" + key, value);
    } catch {
      /* In-memory play still works. */
    }
  }

  function setMode(mode) {
    const isWorld = mode === "world";
    cancelStroke();
    UI.mouse.inside = false;
    UI.shift = false;
    drawing = null;
    outline.hidden = true;
    get("discovery").hidden = true;
    world.hidden = !isWorld;
    get("worldActions").hidden = !isWorld;
    get("playActions").hidden = isWorld;
    playground.hidden = isWorld;
    get("worldMode").setAttribute("aria-pressed", isWorld);
    get("playgroundMode").setAttribute("aria-pressed", !isWorld);
    document.title = "Grainshift · " + (isWorld ? "Ember Falls" : "Playground");
    if (isWorld) render();
  }
  for (const mode of ["world", "playground"]) {
    get(mode + "Mode").onclick = () => {
      setMode(mode);
      remember("mode", mode);
      const url = new URL(location.href);
      if (url.searchParams.has("mode") && url.protocol !== "file:") {
        url.searchParams.set("mode", mode);
        history.replaceState(null, "", url);
      }
    };
  }

  // A short tone for discovery and a rate-limited hiss for hot contact.
  function tone(frequency, delay, duration, volume) {
    if (!sound || !soundContext) return;
    const at = soundContext.currentTime + delay;
    const gain = soundContext.createGain();
    const oscillator = soundContext.createOscillator();
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(volume, at + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    oscillator.connect(gain).connect(soundContext.destination);
    oscillator.start(at);
    oscillator.stop(at + duration);
  }
  let lastHiss = 0;
  function hiss() {
    if (!sound || !soundContext || soundContext.currentTime < lastHiss + 0.13) return;
    const at = soundContext.currentTime;
    lastHiss = at;
    const data = soundContext.createBuffer(1, Math.floor(soundContext.sampleRate * 0.42), soundContext.sampleRate);
    const channel = data.getChannelData(0);
    for (let i = 0; i < channel.length; i++) channel[i] = (rand() - 0.5) * 0.06 * Math.pow(1 - i / channel.length, 2);
    const source = soundContext.createBufferSource();
    source.buffer = data;
    source.connect(soundContext.destination);
    source.start(at);
  }

  get("soundToggle").hidden = !window.AudioContext;
  get("soundToggle").onclick = () => {
    soundContext ??= new AudioContext();
    sound = !sound;
    if (sound) soundContext.resume().catch(() => {});
    get("soundToggle").setAttribute("aria-pressed", sound);
    tone(660, 0, 0.18, 0.05);
  };

  const recipes = {
    magma_water: ["Water + Magma", "Rock & steam"],
    sand_water: ["Sand + Water", "Wet sand"],
    magma_ice: ["Ice + Magma", "Rock & steam"],
    magma_rock: ["Rock + Magma", "Molten rock"],
    magma_sand: ["Sand + Magma", "Sandstone"],
  };
  const learned = new Set((read("ember_falls") || "").split(",").filter((key) => Object.hasOwn(recipes, key)));
  let timer;
  function updateJournal() {
    const progress = learned.size + "/" + Object.keys(recipes).length;
    get("discoveryCount").textContent = progress;
    get("journalButton").setAttribute("aria-label", "Journal " + progress);
    const entries = get("recipes");
    entries.replaceChildren();
    for (const [key, [pair, product]] of Object.entries(recipes)) {
      const row = document.createElement("div");
      const outcome = document.createElement("span");
      outcome.textContent = learned.has(key) ? product : "?";
      row.append(pair, outcome);
      entries.append(row);
    }
  }
  function recordReaction(other, type) {
    const key = other + "_" + type;
    if (learned.has(key)) return;
    learned.add(key);
    remember("ember_falls", [...learned].join(","));
    updateJournal();
    const result = get("discovery");
    result.textContent = recipes[key].join(" → ");
    result.hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => (result.hidden = true), 3200);
    tone(659, 0, 0.35, 0.042);
    tone(988, 0.12, 0.52, 0.042);
  }
  get("journalButton").onclick = () => {
    drawing = null;
    journal.showModal();
  };
  for (const dialog of dialogs) {
    dialog.onclick = (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      if (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      )
        dialog.close();
    };
  }

  const canOpenDam = () => !board.opened && (!run || run.mission.dam);
  function updateControls() {
    get("worldUndo").disabled = !undo.length;
    get("worldRedo").disabled = !redo.length;
    get("openDam").hidden = !canOpenDam();
    get("worldPause").setAttribute("aria-pressed", paused);
    get("worldPause").setAttribute("aria-label", paused ? "Resume" : "Pause");
    get("worldPause").title = paused ? "Resume (Space)" : "Pause (Space)";
  }
  const takeSnapshot = () => ({ board: board.snapshot(), run: run?.snapshot() });
  function checkpoint() {
    undo.push(takeSnapshot());
    if (undo.length > 24) undo.shift();
    redo.length = 0;
    updateControls();
  }
  function restore(from, to) {
    if (!from.length) return;
    drawing = null;
    to.push(takeSnapshot());
    const saved = from.pop();
    board.restore(saved.board);
    run?.restore(saved.run);
    get("discovery").hidden = true;
    updateControls();
    updateMission();
    render();
  }
  function togglePause() {
    paused = !paused;
    updateControls();
  }
  function restart() {
    if (run) {
      playMission(run.mission);
      return;
    }
    checkpoint();
    drawing = null;
    paused = false;
    board.reset();
    get("discovery").hidden = true;
    updateControls();
    render();
  }
  function openDam() {
    if (!canOpenDam()) return;
    checkpoint();
    board.openDam();
    tone(208, 0, 0.16, 0.05);
    tone(139, 0.08, 0.21, 0.06);
    updateControls();
    render();
  }
  get("worldPause").onclick = togglePause;
  get("worldUndo").onclick = () => restore(undo, redo);
  get("worldRedo").onclick = () => restore(redo, undo);
  get("worldRestart").onclick = restart;
  get("openDam").onclick = openDam;

  // ---------- missions ----------
  const stars = {};
  try {
    const saved = JSON.parse(read("missions")) ?? {};
    for (const { id } of worldMissions) if ([1, 2, 3].includes(saved[id])) stars[id] = saved[id];
  } catch {
    /* Start over if the saved progress is unreadable. */
  }
  function showStars(element, count) {
    element.replaceChildren(
      ...[1, 2, 3].map((n) => {
        const star = document.createElement("span");
        star.textContent = "★";
        star.classList.toggle("lit", n <= count);
        return star;
      }),
    );
    element.setAttribute("aria-label", `${count} of 3 stars`);
  }
  function updateStarCount() {
    const earned = Object.values(stars).reduce((sum, count) => sum + count, 0);
    const progress = earned + "/" + worldMissions.length * 3;
    get("starCount").textContent = "★ " + progress;
    get("missionsButton").setAttribute("aria-label", `Missions, ${progress} stars`);
  }
  function openMissions() {
    drawing = null;
    get("missionList").replaceChildren(
      ...worldMissions.map((mission, i) => {
        const button = document.createElement("button");
        const text = document.createElement("span");
        const name = document.createElement("strong");
        const best = document.createElement("span");
        name.textContent = `${i + 1}. ${mission.name}`;
        text.append(name, mission.goal);
        best.className = "stars";
        best.setAttribute("role", "img");
        showStars(best, stars[mission.id] ?? 0);
        button.append(text, best);
        button.onclick = () => playMission(mission);
        return button;
      }),
    );
    missionDialog.showModal();
  }
  function selectMaterial(name) {
    material = name;
    for (const item of brushes) item.setAttribute("aria-pressed", item.dataset.material === name);
  }
  function resetHistory(saved = { undo: [], redo: [] }) {
    undo.splice(0, undo.length, ...saved.undo);
    redo.splice(0, redo.length, ...saved.redo);
  }
  function playMission(mission) {
    for (const dialog of dialogs) dialog.close();
    if (!run) freePlay = { board: board.snapshot(), undo: [...undo], redo: [...redo], material, radius };
    const replay = run?.mission === mission;
    resetHistory();
    drawing = null;
    paused = false;
    run = startMission(mission, board);
    if (!replay) {
      selectMaterial(Object.keys(mission.supply)[0]);
      changeRadius((mission.brush ?? 1) - radius);
    }
    get("missionGoal").textContent = mission.goal;
    get("missionTip").textContent = mission.tip;
    get("discovery").hidden = true;
    updateControls();
    updateMission();
    render();
  }
  function leaveMission() {
    if (!run) return;
    run = null;
    drawing = null;
    paused = false;
    board.restore(freePlay.board);
    resetHistory(freePlay);
    selectMaterial(freePlay.material);
    changeRadius(freePlay.radius - radius);
    updateControls();
    updateMission();
    render();
  }
  // Refresh the goal and supplies. Only touch the page when something changed.
  let shown = "";
  function updateMission() {
    const state = run ? JSON.stringify([run.mission.id, run.left, run.status(), run.progress, run.result]) : "";
    if (state === shown) return;
    shown = state;
    get("missionBar").hidden = !run;
    for (const button of brushes) {
      const left = run?.left[button.dataset.material];
      button.disabled = !!run && left === undefined;
      button.classList.toggle("empty", left === 0);
      if (left === undefined) delete button.dataset.left;
      else button.dataset.left = left;
    }
    if (!run) return;
    const [three, two] = run.mission.stars;
    const possible = run.used <= three ? 3 : run.used <= two ? 2 : 1;
    get("missionProgress").value = run.progress;
    get("missionStatus").textContent = run.result === "won" ? "Complete" : run.result === "lost" ? "Failed" : run.status();
    showStars(get("missionStars"), run.result === "lost" ? 0 : possible);
    get("missionUsed").textContent = possible === 1 ? `${run.used} used` : `${run.used} / ${possible === 3 ? three : two} used`;
  }
  function finishMission() {
    const { mission } = run;
    const won = run.result === "won";
    const earned = run.stars();
    drawing = null;
    if (won) {
      stars[mission.id] = Math.max(earned, stars[mission.id] ?? 0);
      remember("missions", JSON.stringify(stars));
      updateStarCount();
      [523, 659, 784, 1047].forEach((note, i) => tone(note, i * 0.11, 0.4, 0.045));
    } else [294, 220, 147].forEach((note, i) => tone(note, i * 0.16, 0.35, 0.05));
    get("resultTitle").textContent = won ? "Mission complete" : "Mission failed";
    get("resultStars").hidden = !won;
    showStars(get("resultStars"), earned);
    const next = worldMissions[worldMissions.indexOf(mission) + 1];
    get("resultText").textContent = !won
      ? `${run.reason} ${mission.tip}`
      : earned === 3
        ? `You used only ${run.used} grains. That's the top rating.`
        : `You used ${run.used} grains. Use ${mission.stars[2 - earned]} or fewer for ${earned === 2 ? "three" : "two"} stars.`;
    const primary = get("resultPrimary"),
      secondary = get("resultSecondary");
    primary.textContent = !won ? "Try again" : next ? "Next mission" : "All missions";
    primary.onclick = !won ? restart : next ? () => playMission(next) : () => { missionResult.close(); openMissions(); };
    secondary.textContent = won ? "Play again" : "Undo last move";
    secondary.hidden = !won && !undo.length;
    secondary.onclick = won ? restart : () => { missionResult.close(); restore(undo, redo); };
    missionResult.showModal();
    primary.focus();
  }
  get("missionsButton").onclick = openMissions;
  get("leaveMission").onclick = leaveMission;

  function changeRadius(delta) {
    radius = clamp(radius + delta, 0, 10);
    get("smaller").disabled = radius === 0;
    get("larger").disabled = radius === 10;
    get("worldSize").textContent = radius * 2 + 1 + " px";
    outline.style.width = ((radius * 2 + 1) * 100) / WORLD_WIDTH + "%";
  }
  get("smaller").onclick = () => changeRadius(-1);
  get("larger").onclick = () => changeRadius(1);
  // A mouse sends one event per notch, a trackpad a stream of small ones. Step
  // at the start of a gesture, then once per stretch of travel. A pinch arrives
  // with ctrlKey and smaller deltas, and pinching out grows the brush.
  let lastWheel = -Infinity,
    direction = 0,
    travel = 0;
  canvas.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      const delta = event.deltaY * (event.deltaMode ? 16 : 1) * (event.ctrlKey ? -5 : 1);
      if (!delta) return;
      const fresh = event.timeStamp - lastWheel > 200 || Math.sign(delta) !== direction;
      lastWheel = event.timeStamp;
      direction = Math.sign(delta);
      travel = fresh ? 50 : travel + Math.abs(delta);
      if (travel < 50) return;
      travel = 0;
      changeRadius(direction);
    },
    { passive: false },
  );

  for (const button of brushes) {
    button.onclick = () => {
      selectMaterial(button.dataset.material);
      tone(440, 0, 0.1, 0.028);
    };
  }

  function position(event) {
    const bounds = canvas.getBoundingClientRect();
    return [
      Math.floor(((event.clientX - bounds.left) * WORLD_WIDTH) / bounds.width),
      Math.floor(((event.clientY - bounds.top) * WORLD_HEIGHT) / bounds.height),
    ];
  }
  function paint(x = drawing.x, y = drawing.y, limit) {
    if (run) run.paint(x, y, drawing.type, radius, limit);
    else board.paint(x, y, drawing.type, radius);
  }
  // Holding still pours a steady stream. Missions slow it to a trickle, so
  // that limited supplies last and can be placed with care.
  function pour() {
    if (!run) paint();
    else if (board.time % 10 === 0) paint(drawing.x, drawing.y, radius * 2 + 1);
  }
  canvas.oncontextmenu = (event) => event.preventDefault();
  canvas.onpointerdown = (event) => {
    if (drawing || ![0, 2].includes(event.button) || (run && (event.button === 2 || run.result))) return;
    const [x, y] = position(event);
    if (
      event.button === 0 &&
      canOpenDam() &&
      x >= DAM.left - 1 &&
      x <= DAM.right + 1 &&
      y >= DAM.top - 2 &&
      y < DAM.bottom
    ) {
      openDam();
      return;
    }
    if (run && !run.left[material]) return;
    canvas.setPointerCapture(event.pointerId);
    checkpoint();
    drawing = { x, y, pointer: event.pointerId, buttons: event.button === 2 ? 2 : 1, type: event.button === 2 ? "erase" : material };
    paint();
    updateMission();
    render();
  };
  canvas.onpointermove = (event) => {
    const [x, y] = position(event);
    if (event.pointerType === "mouse") {
      outline.hidden = false;
      outline.style.left = ((x + 0.5) * 100) / WORLD_WIDTH + "%";
      outline.style.bottom = ((WORLD_HEIGHT - y - 0.5) * 100) / WORLD_WIDTH + "cqw";
    }
    if (drawing?.pointer !== event.pointerId) return;
    if (!(event.buttons & drawing.buttons)) { drawing = null; return; }
    for (const [cx, cy] of linePoints(drawing.x, drawing.y, x, y)) paint(cx, cy);
    drawing.x = x;
    drawing.y = y;
    if (paused) {
      updateMission();
      render();
    }
  };
  canvas.onpointerleave = () => {
    outline.hidden = true;
  };
  canvas.onpointerup =
    canvas.onpointercancel =
    canvas.onlostpointercapture =
      (event) => {
        if (drawing?.pointer === event.pointerId) drawing = null;
      };
  window.addEventListener("blur", () => {
    drawing = null;
    outline.hidden = true;
  });
  document.addEventListener("visibilitychange", () => { if (document.hidden) drawing = null; });
  document.addEventListener("keydown", (event) => {
    if (world.hidden || dialogs.some((dialog) => dialog.open) || event.target.closest?.("article")) return;
    if (event.ctrlKey || event.metaKey) {
      if (event.code !== "KeyZ" && event.code !== "KeyY") return;
      event.preventDefault();
      if (event.shiftKey || event.code === "KeyY") restore(redo, undo);
      else restore(undo, redo);
    } else if (event.code === "Space") {
      event.preventDefault();
      if (!event.repeat) togglePause();
    } else if (event.code === "KeyR" && !event.repeat) restart();
    else if (event.key === "-" || event.key === "[") changeRadius(-1);
    else if (["=", "+", "]"].includes(event.key)) changeRadius(1);
  });

  // Only the visible mode advances. Accumulate time across display refreshes.
  const stepMs = 1000 / 36;
  let previous = performance.now(),
    elapsedWorld = 0;
  function frame(now) {
    // Ask for the next frame first, so one bad frame cannot stop the game.
    requestAnimationFrame(frame);
    const elapsed = Math.min(250, now - previous);
    previous = now;
    if (world.hidden) playgroundFrame(elapsed);
    else if (!paused && !dialogs.some((dialog) => dialog.open)) {
      elapsedWorld += elapsed;
      if (elapsedWorld >= stepMs) {
        while (elapsedWorld >= stepMs) {
          if (drawing) pour();
          board.step();
          elapsedWorld -= stepMs;
          if (run && !run.result) {
            run.step();
            if (run.result) {
              elapsedWorld = 0;
              finishMission();
            }
          }
        }
        updateMission();
        render();
      }
    }
  }
  const requestedMode = new URLSearchParams(location.search).get("mode");
  setMode((requestedMode || read("mode")) === "playground" ? "playground" : "world");
  changeRadius(0);
  updateJournal();
  updateStarCount();
  updateControls();
  requestAnimationFrame(frame);
})();
