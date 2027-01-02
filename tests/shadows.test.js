import assert from "node:assert/strict";
import { test } from "node:test";

import { shadowsOf } from "../js/ui/shadows.js";

// The shadows of a map where "." is floor, in pixels of images of 8x8.
function shadowsIn(rows) {
  const isFloor = (x, y) => rows[y]?.[x] === ".";
  const tiles = rows.flatMap((row, y) => [...row].map((_, x) => ({ x, y })))
    .filter(({ x, y }) => isFloor(x, y));
  return shadowsOf(tiles, isFloor).map((shadow) => shadow.map((side) => side * 8));
}

test("a wall from side to side of a room has a single shadow, as wide as the room", () => {
  assert.deepEqual(shadowsIn(["#####", "#...#", "#...#"]), [[8, 8, 24, 1.5]]);
});

test("the shadow starts half a pixel inside the corner of a wall that sticks out", () => {
  assert.deepEqual(shadowsIn(["#.##", "#..#"]).at(-1), [16.5, 8, 7.5, 1.5]);
  assert.deepEqual(shadowsIn(["##.#", "#..#"]).at(-1), [8, 8, 7.5, 1.5]);
});

test("a wall that sticks out at both ends has a shadow too", () => {
  assert.deepEqual(shadowsIn(["...", ".#.", "..."]).at(-1), [8.5, 16, 7, 1.5]);
});
