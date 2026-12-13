"use strict";

// The static poster and this layer share Ember Falls' 240 × 160 pixel grid.
const falls = document.getElementById("falls");
const ctx = falls.getContext("2d");

function pixel(x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), w, h);
}

function paintFalls(t) {
  ctx.clearRect(0, 0, falls.width, falls.height);

  // Ripples accelerate over the lip and break into spray at the bottom.
  for (let i = 0; i < 22; i++) {
    const age = (t * 0.65 + i * 0.618) % 1;
    const x = 26 + age * 49;
    pixel(x, 98 + (i * 5) % 9 + Math.sin(t * 3 + i), 1 + i % 4, 1, "#adffff8c");
  }
  for (let i = 0; i < 26; i++) {
    const age = (t * 1.45 + i * 0.618) % 1;
    const x = 73 + 8 * age + (i % 7);
    const y = 101 + 20 * age * age + (i % 4);
    pixel(x, y, 1, 1 + Math.floor(3 * age), i % 2 ? "#aaffffbc" : "#4edfffbd");
  }
  for (let i = 0; i < 15; i++) {
    const age = (t * 1.8 + i * 0.37) % 1;
    pixel(84 + i % 5 + age * 9, 123 - Math.sin(age * Math.PI) * (i % 7), 1, 1, "#c2ffff");
    pixel(88 + age * 18, 122 + 8 * age + (i % 3), i % 3 + 1, 1, "#8be9ffae");
  }

  // Drifting steam, glowing coals and ascending embers.
  for (let i = 0; i < 14; i++) {
    const age = (t * 0.38 + i * 0.618) % 1;
    const x = 106 + i % 6 + Math.sin(t * 1.4 + i) * 3 + age * 5;
    const y = 131 - 29 * age;
    const size = 1 + Math.floor(age * 5);
    ctx.globalAlpha = (1 - age) * 0.47;
    pixel(x - size, y - size + 1, size * 2 + 1, size * 2 - 1, "#fff");
    pixel(x - size + 1, y - size, size * 2 - 1, size * 2 + 1, "#fff");
  }
  for (let i = 0; i < 40; i++) {
    const age = (t * (0.43 + 0.08 * (i % 6)) + i * 0.33) % 1;
    const x = 113 + (i * 59) % 95;
    ctx.globalAlpha = 1 - age;
    pixel(x + Math.sin(i + t * 3) * 2, 132 - age * (10 + i % 20), 1, 1 + i % 2, "#ffb844");
    pixel(x - 6 * age, 134 + i % 5, 2 + i % 4, 1, "#ffdb47");
  }
  ctx.globalAlpha = 1;
}

const toggle = document.getElementById("motion");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
let enabled = !reduced.matches;
let visible = true;
let frame;
let previous;
let elapsed = 0;

function tick(now) {
  if (previous === undefined) previous = now;
  if (now - previous >= 1000 / 24) {
    elapsed += (now - previous) / 1000;
    previous = now;
    paintFalls(elapsed);
  }
  frame = requestAnimationFrame(tick);
}

function updateMotion() {
  cancelAnimationFrame(frame);
  previous = undefined;
  const running = enabled && visible && !document.hidden;
  document.documentElement.classList.toggle("moving", running);
  toggle.title = enabled ? "Pause animations" : "Play animations";
  toggle.setAttribute("aria-label", toggle.title);
  if (running) frame = requestAnimationFrame(tick);
}

try {
  const saved = localStorage.getItem("pixigo_motion");
  if (saved !== null) enabled = saved === "on";
} catch { /* Storage is optional. */ }
toggle.hidden = false;
toggle.addEventListener("click", () => {
  enabled = !enabled;
  try {
    localStorage.setItem("pixigo_motion", enabled ? "on" : "off");
  } catch { /* Keep the preference for this visit. */ }
  updateMotion();
});
reduced.addEventListener("change", () => {
  enabled = !reduced.matches;
  updateMotion();
});
document.addEventListener("visibilitychange", updateMotion);
new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting;
  updateMotion();
}).observe(document.querySelector(".games"));
paintFalls(0);
updateMotion();
