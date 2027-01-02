import assert from "node:assert/strict";
import { test } from "node:test";

import { imagesAt, tileImages, tilesOfFloor } from "../js/ui/tiles.js";

const TILES = { wall: "w", extra_walls: ["w1", "w2"], floor: "f", obstacles: ["o1", "o2"] };
const places = Array.from({ length: 3000 }, (_, i) => ({ x: (i % 60) - 30, y: Math.floor(i / 60) - 25 }));

test("without images, the map is drawn as plain colors", () => {
  for (const kind of ["wall", "floor", "obstacle"]) assert.deepEqual(imagesAt({}, kind, { x: 0, y: 0 }, "a"), []);
});

test("extra images go over the usual one in some places, always the same for a seed", () => {
  const seen = places.map((place) => imagesAt(TILES, "wall", place, "a"));
  assert.deepEqual(seen, places.map((place) => imagesAt(TILES, "wall", place, "a")));
  assert.notDeepEqual(seen, places.map((place) => imagesAt(TILES, "wall", place, "b")));
  assert.ok(seen.every(([usual]) => usual === "w"));
  const extras = seen.map((names) => names[1]).filter(Boolean);
  assert.ok(extras.length > 400 && extras.length < 600, `${extras.length} extras`);
  assert.deepEqual([...new Set(extras)].sort(), ["w1", "w2"]);
});

test("the floor without extra images is always the same, and obstacles have one of theirs", () => {
  for (const place of places) {
    assert.deepEqual(imagesAt(TILES, "floor", place, "a"), ["f"]);
    assert.equal(imagesAt(TILES, "obstacle", place, "a").length, 1);
  }
  const obstacles = new Set(places.map((place) => imagesAt(TILES, "obstacle", place, "a")[0]));
  assert.deepEqual([...obstacles].sort(), ["o1", "o2"]);
});

test("extra images do not need a usual one", () => {
  const seen = places.map((place) => imagesAt({ extra_floors: ["f1"] }, "floor", place, "a").join());
  assert.deepEqual([...new Set(seen)].sort(), ["", "f1"]);
});

test("every image is listed, to load it", () => {
  assert.deepEqual(tileImages({ 1: TILES, 3: { wall: "x" } }), ["w", "w1", "w2", "f", "o1", "o2", "x"]);
  assert.deepEqual(tileImages({}), []);
});

test("each floor has its tiles, or the ones of floor 1", () => {
  const byFloor = { 1: { wall: "a" }, 3: { wall: "c" } };
  assert.deepEqual([1, 2, 3, 4].map((number) => tilesOfFloor(byFloor, number).wall), ["a", "a", "c", "a"]);
  assert.deepEqual(tilesOfFloor({ 3: { wall: "c" } }, 2), {});
});
