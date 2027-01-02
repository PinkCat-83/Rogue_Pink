import assert from "node:assert/strict";
import { test } from "node:test";

import { outlineOf } from "../js/ui/wall-outline.js";

// Draws the outline of a map, where "#" is a wall, with 8x8 pixels per tile.
function draw(rows) {
  const isWall = (x, y) => rows[y]?.[x] === "#";
  const pixels = rows.flatMap((row) => Array.from({ length: 8 }, () => Array(row.length * 8).fill(" ")));
  rows.forEach((row, y) => [...row].forEach((tile, x) => {
    if (tile !== "#") return;
    for (const [left, top, width, height] of outlineOf({ x, y }, isWall)) {
      for (let v = top * 8; v < (top + height) * 8; v++) {
        for (let u = left * 8; u < (left + width) * 8; u++) pixels[v][u] = "x";
      }
    }
  }));
  return pixels;
}

test("a pixel is in the outline if it is of a wall and touches something else, even in diagonal", () => {
  const rows = ["#####.", "#..##.", "#.#...", "######", ".##.#."];
  const isWall = (u, v) => rows[Math.floor(v / 8)]?.[Math.floor(u / 8)] === "#";
  draw(rows).forEach((line, v) => line.forEach((pixel, u) => {
    const around = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => isWall(u + dx, v + dy)));
    assert.equal(pixel === "x", isWall(u, v) && around.includes(false), `pixel ${u},${v}`);
  }));
});
