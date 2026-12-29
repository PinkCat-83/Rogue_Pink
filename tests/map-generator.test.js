import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { generateFloor } from "../js/core/map-generator.js";
import { validateFloorConfig } from "../js/core/floor-config.js";
import { Grid, keyOf } from "../js/core/grid.js";

const config = JSON.parse(
  readFileSync(new URL("../content/settings/floor_01.json", import.meta.url), "utf8"),
);
const FLOORS = 5000;
const floors = Array.from({ length: FLOORS }, (_, i) => generateFloor(config, `test-${i}`));
const tilesOf = (r) => {
  const list = [];
  for (let y = r.y; y < r.y + r.height; y++) for (let x = r.x; x < r.x + r.width; x++) list.push({ x, y });
  return list;
};

test("the base configuration is valid and always produces a floor", () => {
  assert.deepEqual(validateFloorConfig(config), []);
  assert.ok(floors.every(Boolean));
});

test("the same seed gives the same floor", () => {
  assert.deepEqual(generateFloor(config, "abc").steps, generateFloor(config, "abc").steps);
});

test("the exit is always reachable, even treating events as passable only", () => {
  for (const f of floors) {
    const seen = f.grid.reachableFrom(0, 0, (t) => t.feature !== "obstacle");
    assert.ok(seen.has(keyOf(f.exit.x, f.exit.y)), f.seed);
  }
});

test("the direct path is connected and has no obstacles", () => {
  for (const f of floors) {
    const seen = f.grid.reachableFrom(0, 0, (t) =>
      f.directPath.has(keyOf(t.x, t.y)) && t.feature !== "obstacle");
    assert.equal(seen.size, f.directPath.size, f.seed);
  }
});

test("the exit is never reachable without visiting another room", () => {
  for (const f of floors) {
    const seen = f.grid.reachableFrom(0, 0, (t) => t.room === null || t.room === f.exitRoom.id);
    assert.ok(!seen.has(keyOf(f.exit.x, f.exit.y)), f.seed);
  }
});

test("room counts and sizes respect the configuration", () => {
  for (const f of floors) {
    const regular = f.rooms.filter((r) => !r.isExtra);
    assert.ok(regular.length >= config.min_rooms && regular.length <= config.max_rooms);
    for (const r of f.rooms) {
      for (const size of [r.width, r.height]) {
        assert.ok(size >= config.min_room_size && size <= config.max_room_size);
      }
      assert.ok(r.usedWalls.size <= config.max_corridors_per_room);
    }
  }
});

test("rooms never touch each other", () => {
  for (const f of floors) {
    for (const a of f.rooms) for (const b of f.rooms) {
      if (a.id >= b.id) continue;
      const apart = a.x + a.width < b.x || b.x + b.width < a.x
        || a.y + a.height < b.y || b.y + b.height < a.y;
      assert.ok(apart, f.seed);
    }
  }
});

test("corridors have the right length and are one tile wide", () => {
  for (const f of floors) {
    for (const c of f.corridors) {
      const carved = c.tiles.filter((t) => !t.crossing).length;
      assert.ok(carved >= config.min_corridor_length && carved <= config.max_corridor_length);
    }
    for (const { x, y } of f.grid.tiles.values()) {
      const block = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([dx, dy]) => f.grid.get(x + dx, y + dy));
      assert.ok(!block.every((t) => t && t.room === null), f.seed);
    }
  }
});

test("events and obstacles respect the configuration", () => {
  for (const f of floors) {
    for (const r of f.rooms) {
      const features = tilesOf(r).map((t) => f.grid.get(t.x, t.y).feature);
      const events = features.filter((v) => v === "event").length;
      const obstacles = features.filter((v) => v === "obstacle").length;
      assert.ok(events >= config.min_events_per_room && events <= config.max_events_per_room, f.seed);
      if (r.isExtra) assert.equal(events, 1);
      assert.ok(obstacles <= config.max_obstacles);
      if (Math.min(r.width, r.height) < config.min_room_size_with_obstacles) assert.equal(obstacles, 0);
    }
  }
});

test("replaying the steps rebuilds the same floor", () => {
  for (const f of floors.slice(0, 300)) {
    const grid = new Grid();
    for (const step of f.steps) for (const { x, y, ...rest } of step.tiles) grid.set(x, y, rest);
    assert.deepEqual([...grid.tiles], [...f.grid.tiles]);
  }
});

test("impossible settings are reported", () => {
  const bad = { ...config, min_rooms: 9, straight_chance: 2, min_main_path_rooms: 1 };
  assert.equal(validateFloorConfig(bad).length, 3);
});
