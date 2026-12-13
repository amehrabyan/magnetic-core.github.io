"use strict";

// Observations at 36, 180 and 360 simulation steps from the same starting scene.
// Each value counts grains converted into magma or sandstone in the recorded run.
const runs = {
  rock: { product: "melted", small: [0, 29, 29], large: [0, 8, 20] },
  sand: { product: "fused", small: [5, 29, 29], large: [6, 54, 128] },
};
const controls = document.querySelector("#experiment");
const frames = [36, 180, 360];
function compare() {
  const material = controls.elements.material.value;
  const index = Number(controls.elements.time.value);
  const run = runs[material];
  for (const [size, diameter, amount] of [["small", 7, 29], ["large", 21, 317]]) {
    const figure = document.getElementById(size);
    const count = run[size][index];
    const caption = count + " of " + amount + " " + run.product;
    const image = figure.querySelector("img");
    image.src = material + diameter + "-" + frames[index] + ".png";
    image.alt = diameter + " px " + material + " drop at " + frames[index] / 36 + " seconds";
    figure.querySelector("strong").textContent = caption;
    figure.querySelector("meter").value = count;
  }
}
controls.addEventListener("change", compare);
controls.hidden = false;
compare();
