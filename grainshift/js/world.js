"use strict";

(() => {
  const get = (id) => document.getElementById(id);
  const world = get("world");
  const canvas = get("worldCanvas");
  const outline = get("brushOutline");
  const journal = get("journal");
  const brushes = document.querySelectorAll("[data-material]");
  const board = createEmberFalls(recordReaction, hiss);
  const render = createWorldRenderer(canvas, board);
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
  journal.onclick = (event) => {
    if (event.target !== journal) return;
    const rect = journal.getBoundingClientRect();
    if (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    )
      journal.close();
  };

  function updateControls() {
    get("worldUndo").disabled = !undo.length;
    get("worldRedo").disabled = !redo.length;
    get("openDam").hidden = board.opened;
    get("worldPause").setAttribute("aria-pressed", paused);
    get("worldPause").setAttribute("aria-label", paused ? "Resume" : "Pause");
    get("worldPause").title = paused ? "Resume (Space)" : "Pause (Space)";
  }
  function checkpoint() {
    undo.push(board.snapshot());
    if (undo.length > 24) undo.shift();
    redo.length = 0;
    updateControls();
  }
  function restore(from, to) {
    if (!from.length) return;
    drawing = null;
    to.push(board.snapshot());
    board.restore(from.pop());
    get("discovery").hidden = true;
    updateControls();
    render();
  }
  function togglePause() {
    paused = !paused;
    updateControls();
  }
  function restart() {
    checkpoint();
    drawing = null;
    paused = false;
    board.reset();
    get("discovery").hidden = true;
    updateControls();
    render();
  }
  function openDam() {
    if (board.opened) return;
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

  function changeRadius(delta) {
    radius = clamp(radius + delta, 0, 10);
    get("smaller").disabled = radius === 0;
    get("larger").disabled = radius === 10;
    get("worldSize").textContent = radius * 2 + 1 + " px";
    outline.style.width = ((radius * 2 + 1) * 100) / WORLD_WIDTH + "%";
  }
  get("smaller").onclick = () => changeRadius(-1);
  get("larger").onclick = () => changeRadius(1);
  canvas.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      changeRadius(Math.sign(event.deltaY));
    },
    { passive: false },
  );

  for (const button of brushes) {
    button.onclick = () => {
      material = button.dataset.material;
      for (const item of brushes) item.setAttribute("aria-pressed", item === button);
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
  function paint() {
    board.paint(drawing.x, drawing.y, drawing.type, radius);
  }
  canvas.oncontextmenu = (event) => event.preventDefault();
  canvas.onpointerdown = (event) => {
    if (drawing || ![0, 2].includes(event.button)) return;
    const [x, y] = position(event);
    if (
      event.button === 0 &&
      !board.opened &&
      x >= DAM.left - 1 &&
      x <= DAM.right + 1 &&
      y >= DAM.top - 2 &&
      y < DAM.bottom
    ) {
      openDam();
      return;
    }
    canvas.setPointerCapture(event.pointerId);
    checkpoint();
    drawing = { x, y, pointer: event.pointerId, buttons: event.button === 2 ? 2 : 1, type: event.button === 2 ? "erase" : material };
    paint();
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
    for (const [cx, cy] of linePoints(drawing.x, drawing.y, x, y)) board.paint(cx, cy, drawing.type, radius);
    drawing.x = x;
    drawing.y = y;
    if (paused) render();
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
    if (world.hidden || journal.open || event.target.closest?.("article")) return;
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
    const elapsed = Math.min(250, now - previous);
    previous = now;
    if (world.hidden) playgroundFrame(elapsed);
    else if (!paused && !journal.open) {
      elapsedWorld += elapsed;
      if (elapsedWorld >= stepMs) {
        while (elapsedWorld >= stepMs) {
          if (drawing) paint();
          board.step();
          elapsedWorld -= stepMs;
        }
        render();
      }
    }
    requestAnimationFrame(frame);
  }
  const requestedMode = new URLSearchParams(location.search).get("mode");
  setMode((requestedMode || read("mode")) === "playground" ? "playground" : "world");
  changeRadius(0);
  updateJournal();
  updateControls();
  requestAnimationFrame(frame);
})();
