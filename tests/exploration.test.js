import test from "node:test";
import assert from "node:assert/strict";
import { Exploration } from "../js/core/exploration.js";
import { DIRECTIONS, Grid } from "../js/core/grid.js";

// Made up here, so changing how far the character sees does not break the tests.
const settings = { darkness_by_distance: [0, 0, 0.75] };

function corridor() {
  const grid = new Grid();
  ["start", "event", "exit", "obstacle"].forEach((feature, x) => grid.set(x, 0, { feature }));
  return new Exploration({ grid, start: { x: 0, y: 0 } }, settings);
}

test("the light is clear at one tile, 75% dark at two and black beyond", () => {
  const walk = corridor();
  assert.deepEqual([0, 1, 2, 3].map((x) => walk.darknessAt(x, 0)), [0, 0, 0.75, 1]);
  assert.equal(walk.darknessAt(1, 1), 0);
  assert.equal(walk.darknessAt(-2, 1), 0.75);
});

test("walls and obstacles block, and events happen once", () => {
  const walk = corridor();
  assert.equal(walk.move(DIRECTIONS.up), null);
  assert.equal(walk.move(DIRECTIONS.right), "event");
  walk.settleEvent({ id: "once" });
  assert.equal(walk.move(DIRECTIONS.right), "exit");
  assert.equal(walk.move(DIRECTIONS.right), null);
  assert.deepEqual(walk.position, { x: 2, y: 0 });
  assert.equal(walk.move(DIRECTIONS.left), "nothing");
});

test("persistent events happen again on every visit", () => {
  const walk = corridor();
  const trap = { id: "trap", persistent_event: true };
  walk.move(DIRECTIONS.right);
  assert.equal(walk.eventAt(1, 0), null);
  walk.settleEvent(trap);
  walk.move(DIRECTIONS.right);
  assert.equal(walk.eventAt(2, 0), null);
  assert.equal(walk.move(DIRECTIONS.left), "event");
  assert.equal(walk.eventAt(1, 0), trap);
  assert.equal(walk.isFinished(1, 0), false);
});

test("a persistent event can be removed, and nothing takes its place", () => {
  const walk = corridor();
  walk.move(DIRECTIONS.right);
  walk.settleEvent({ id: "trap", persistent_event: true });
  walk.removeEvent();
  assert.equal(walk.eventAt(1, 0), null);
  assert.equal(walk.isFinished(1, 0), true);
  walk.planEvents(() => true, () => assert.fail("nothing to plan"));
  walk.move(DIRECTIONS.right);
  // There is no event on the exit, so nothing changes.
  walk.removeEvent();
  assert.equal(walk.isFinished(2, 0), false);
  assert.equal(walk.move(DIRECTIONS.left), "nothing");
});

test("a persistent event that another one starts stays on the tile instead of it", () => {
  const door = { id: "door", persistent_event: true };
  const shop = { id: "shop", persistent_event: true };
  for (const first of [door, { id: "stranger" }]) {
    const walk = corridor();
    walk.move(DIRECTIONS.right);
    walk.settleEvent(first);
    // One that is not persistent changes nothing.
    walk.replaceEvent({ id: "fight" });
    assert.equal(walk.eventAt(1, 0), first === door ? door : null);
    walk.replaceEvent(shop);
    assert.equal(walk.eventAt(1, 0), shop);
    assert.equal(walk.isFinished(1, 0), false);
    walk.removeEvent();
    assert.equal(walk.isFinished(1, 0), true);
    // Nothing can stay on the exit.
    walk.move(DIRECTIONS.right);
    walk.replaceEvent(shop);
    assert.equal(walk.eventAt(2, 0), null);
  }
});

test("rooms and corridors are told apart", () => {
  const placeOfEvent = (properties) => {
    const walk = corridor();
    walk.floor.grid.set(1, 0, properties);
    let found = null;
    walk.planEvents(() => true, (place) => { found = place; });
    return found;
  };
  assert.equal(placeOfEvent({}), "corridor");
  assert.equal(placeOfEvent({ room: 0 }), "room");
});

// A floor drawn with one letter per tile.
function room(rows, start) {
  const grid = new Grid();
  const features = { "?": "event", X: "exit", "#": "obstacle", ".": null };
  rows.forEach((row, y) => [...row].forEach((letter, x) => {
    if (letter !== " ") grid.set(x, y, { feature: features[letter] });
  }));
  return new Exploration({ grid, start }, settings);
}
const namesOf = (path) => path?.map(({ name }) => name) ?? null;

test("a walk only goes where the character can and knows the way", () => {
  const walk = room([".....#."], { x: 0, y: 0 });
  assert.deepEqual(namesOf(walk.pathTo(2, 0)), ["right", "right"]);
  assert.deepEqual(namesOf(walk.pathTo(0, 0)), []);
  // Not seen yet, a wall and an obstacle.
  assert.equal(walk.pathTo(3, 0), null);
  assert.equal(walk.pathTo(0, 1), null);
  walk.move(DIRECTIONS.right);
  assert.deepEqual(namesOf(walk.pathTo(3, 0)), ["right", "right"]);
  for (let i = 0; i < 3; i++) walk.move(DIRECTIONS.right);
  assert.equal(walk.pathTo(5, 0), null);
  assert.equal(walk.pathTo(6, 0), null);
  // Tiles left behind in the dark are still known.
  assert.equal(walk.darknessAt(0, 0), 1);
  assert.equal(walk.pathTo(0, 0).length, 4);
});

test("a walk goes around events and the exit, unless there is no other way", () => {
  const around = room(["...", ".?.", "..."], { x: 0, y: 1 });
  assert.equal(around.pathTo(2, 1).length, 4);
  assert.deepEqual(namesOf(around.pathTo(1, 1)), ["right"]);
  assert.equal(room([".X."], { x: 0, y: 0 }).pathTo(2, 0).length, 2);
  around.move(DIRECTIONS.right);
  around.settleEvent({ id: "once" });
  around.move(DIRECTIONS.left);
  assert.equal(around.pathTo(2, 1).length, 2);
});

test("an event waits on its tile from the moment the light reaches it", () => {
  const walk = room(["..?..?"], { x: 0, y: 0 });
  const names = ["dog", "chest", "trap"];
  const pick = () => ({ id: names.shift() });
  walk.planEvents(() => true, pick);
  // It keeps the same event until it happens.
  walk.planEvents(() => true, pick);
  assert.equal(walk.eventAt(2, 0).id, "dog");
  assert.equal(walk.eventAt(5, 0), null);
  // Unless it can no longer happen.
  walk.planEvents(({ id }) => id !== "dog", pick);
  assert.equal(walk.eventAt(2, 0).id, "chest");
  walk.move(DIRECTIONS.right);
  walk.move(DIRECTIONS.right);
  walk.settleEvent(walk.eventAt(2, 0));
  walk.planEvents(() => true, () => assert.fail("nothing to plan"));
  assert.equal(walk.eventAt(2, 0), null);
});

test("a walk does not give away an event without an icon until it is found", () => {
  const walk = room([".?.", "..."], { x: 0, y: 0 });
  const plan = (icon) => {
    walk.plannedEvents.clear();
    walk.planEvents(() => true, () => ({ id: "trap", icon, persistent_event: true }));
  };
  plan("spikes");
  assert.equal(walk.pathTo(2, 0).length, 4);
  plan(undefined);
  assert.equal(walk.pathTo(2, 0).length, 4);
  plan("none");
  assert.equal(walk.pathTo(2, 0).length, 2);
  walk.move(DIRECTIONS.right);
  walk.settleEvent(walk.eventAt(1, 0));
  walk.move(DIRECTIONS.left);
  assert.equal(walk.pathTo(2, 0).length, 4);
});

test("without light, a walk can still go to the tiles at the sides", () => {
  const walk = room(["...", "#.."], { x: 0, y: 0 });
  walk.discovered.clear();
  walk.lightRadius = 0;
  assert.deepEqual(namesOf(walk.pathTo(1, 0)), ["right"]);
  assert.deepEqual([walk.pathTo(2, 0), walk.pathTo(0, 1), walk.pathTo(1, 1)], [null, null, null]);
});

test("the tiles to light up are the ones that a walk can reach", () => {
  for (const rows of [["......"], ["..#.", "...."], [".?.", ".X."]]) {
    const walk = room(rows, { x: 0, y: 0 });
    const reachable = walk.reachable();
    for (const { x, y } of walk.floor.grid.tiles.values()) {
      assert.equal(reachable.has(`${x},${y}`), walk.pathTo(x, y) !== null, `${rows} ${x},${y}`);
    }
  }
});
