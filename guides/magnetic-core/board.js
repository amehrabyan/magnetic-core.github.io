"use strict";

// An ordinary hand without magnets. Compare the opening, one dead end,
// and the three placements checked against Magnetic Core's simulatePlacement.
const start = [".#.##.#.", "#.#..#.#", "###..###", "..##...#", "#.#.#.#.", "##..####", ".#.##.#.", "#.#..##."];
const positions = {
  opening: [start, "Find a home for the square before you spend the pair. Which row could you open for the bar?"],
  trap: [[...start], "The pair fills D2 and E2. No line clears. Now neither the square nor the bar fits."],
  square: [[...start], "The square fills D2, E2, D3 and E3. Row 3 clears, leaving five possible starts for the bar."],
  pair: [[...start], "The pair fills C6 and D6. Row 6 clears. Two empty rows now give you ten starts for the bar."],
  bar: [[...start], "The bar takes A3 through D3. You’ve used the whole hand and kept row 6 open for the next deal."],
};
positions.trap[0][1] = "#.#++#.#";
for (const name of ["square", "pair", "bar"]) {
  positions[name][0][1] = name === "square" ? "#.#++#.#" : "#.####.#";
  positions[name][0][2] = name === "bar" ? "++++...." : "........";
  if (name !== "square") positions[name][0][5] = "........";
}

const board = document.querySelector("#diagram");
const controls = document.querySelector("#positions");
function showPosition() {
  const name = controls.elements.position.value;
  const [rows, description] = positions[name];
  const cells = document.createDocumentFragment();
  for (const letter of " ABCDEFGH") {
    const label = document.createElement("span");
    label.textContent = letter;
    cells.append(label);
  }
  rows.forEach((row, index) => {
    const label = document.createElement("span");
    label.textContent = index + 1;
    cells.append(label);
    for (const token of row) {
      const cell = document.createElement("i");
      if (token === "#") cell.className = "tile";
      if (token === "+") cell.className = "new";
      if ((name === "pair" && index === 5) || (name === "square" && index === 2)) cell.className = "cleared";
      cells.append(cell);
    }
  });
  board.replaceChildren(cells);
  document.querySelector("#decision").textContent = description;
}
controls.addEventListener("change", showPosition);
controls.hidden = false;
showPosition();
