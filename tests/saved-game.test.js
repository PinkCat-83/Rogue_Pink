import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Character, randomCreation } from "../js/core/character.js";
import { drawOrder } from "../js/core/events.js";
import { Exploration } from "../js/core/exploration.js";
import { Journal } from "../js/core/journal.js";
import { generateFloor } from "../js/core/map-generator.js";
import { Rng } from "../js/core/rng.js";
import { packGame, unpackGame } from "../js/core/saved-game.js";

const read = (path) => JSON.parse(readFileSync(new URL(`../content/${path}.json`, import.meta.url)));
const settings = read("settings/character");
const LIGHT = 2;
// Made up here, so changing the content of the game does not break the test.
const event = (id) => ({ id, options: ["do_nothing", "a", "b", "c"].map((option) => ({ id: option })) });
const data = {
  character: { ...settings, starting_items: ["torch", "ring", "rope"] },
  exploration: read("settings/exploration"),
  rules: read("settings/rules"),
  traits: read("traits"),
  loot: {},
  items: [
    { id: "torch", max_uses: 3, bonus: 1 },
    { id: "ring", slot: Object.keys(settings.jewel_slots)[0], effects: { max_bonus: { health: 10 } } },
    { id: "rope" },
  ],
  events: [event("trap"), event("chest")],
};
const makeFloor = (config, seed) => ({ ...generateFloor(config, seed), config });

function newGame() {
  const rng = new Rng("game");
  const creation = { name: "Ada", ...randomCreation(settings, data.traits, rng) };
  const character = new Character(data.character, data, creation, LIGHT);
  character.items[0].usesLeft = 1;
  character.change("health", -15);
  character.change("strength", 9);
  character.gold = 7;
  character.seesChances = true;
  const exploration = new Exploration(makeFloor(read("settings/floor_01"), "seed"), data.exploration);
  const [tile] = [...exploration.floor.grid.tiles.values()].filter(({ feature }) => !feature);
  exploration.position = { x: tile.x, y: tile.y };
  exploration.discover();
  exploration.finishedEvents.add("1,1");
  exploration.persistentEvents.set("2,2", drawOrder(data.events[0], rng));
  exploration.plannedEvents.set("3,3", drawOrder(data.events[1], rng));
  const journal = new Journal(data.rules.journal_food_every);
  journal.add("created", creation);
  journal.addStep({ food: 100, health: 50 }, { food: 0, health: 50 });
  return {
    character, colors: { eyes: "#fff" }, exploration, journal, rng, timesSeen: new Map([["trap", 2]]),
  };
}

const store = (game) => JSON.parse(JSON.stringify(packGame(game)));

test("a saved game comes back just as it was", () => {
  const game = newGame();
  const back = unpackGame(store(game), data, LIGHT, makeFloor);
  assert.deepEqual({ ...back.character }, { ...game.character });
  assert.equal(back.character.items[1].usesLeft, Infinity);
  assert.deepEqual(back.exploration, game.exploration);
  assert.deepEqual(back.journal, game.journal);
  assert.deepEqual([back.colors, back.timesSeen], [game.colors, game.timesSeen]);
  // Luck goes on where it was.
  assert.equal(back.rng.next(), game.rng.next());
});

test("a game saved before the real chances could be seen does not show them", () => {
  const saved = store(newGame());
  delete saved.character.seesChances;
  assert.equal(unpackGame(saved, data, LIGHT, makeFloor).character.seesChances, false);
});

test("what was deleted from the content since then disappears from a saved game", () => {
  const game = newGame();
  const changed = {
    ...data,
    items: data.items.filter(({ id }) => id !== "ring"),
    traits: data.traits.filter(({ id }) => id !== game.character.traits[0].id),
    events: [{ ...data.events[1], options: [{ id: "new" }, ...data.events[1].options.slice(0, 3)] }],
  };
  const { character, exploration } = unpackGame(store(game), changed, LIGHT, makeFloor);
  assert.deepEqual(character.items.map(({ id }) => id), ["torch", "rope"]);
  assert.equal(character.jewels.length, 0);
  assert.equal(character.traits.length, game.character.traits.length - 1);
  assert.ok(character.health <= character.highest.health);
  assert.equal(exploration.persistentEvents.size, 0);
  const options = exploration.eventAt(3, 3).options.map(({ id }) => id);
  const before = game.exploration.eventAt(3, 3).options.map(({ id }) => id).filter((id) => id !== "c");
  assert.deepEqual(options, [...before, "new"]);
});

test("a floor that the generator no longer makes the same is explored from the start", () => {
  const saved = store(newGame());
  const { exploration } = unpackGame(saved, data, LIGHT, (config) => makeFloor(config, "another"));
  assert.deepEqual(exploration.position, exploration.floor.start);
  assert.equal(exploration.finishedEvents.size, 0);
});

test("the light source is saved, and the torches of older games go to its place", () => {
  const withSlot = {
    ...data, items: data.items.map((item) => (item.id === "torch" ? { ...item, slot: "light" } : item)),
  };
  // Saved with the torch in the inventory and a second one in better shape.
  const game = newGame();
  const saved = store(game);
  delete saved.character.lightSource;
  saved.character.items.push({ id: "torch", variation: 1, usesLeft: 2 });
  const { character, exploration, journal } = unpackGame(saved, withSlot, LIGHT, makeFloor);
  assert.deepEqual(character.items.map(({ id }) => id), ["rope"]);
  assert.deepEqual([character.lightSource.variation, character.lightSource.usesLeft], [1, 2]);
  // From then on, it comes back as it was.
  const again = unpackGame(store({ ...game, character, exploration, journal }), withSlot, LIGHT, makeFloor);
  assert.deepEqual({ ...again.character }, { ...character });
  character.removeItem(character.lightSource);
  assert.equal(unpackGame(store({ ...game, character }), withSlot, LIGHT, makeFloor).character.lightSource, null);
});

test("the backpack is saved, older games have none, and what no longer fits is kept", () => {
  const withPack = {
    ...data, items: [...data.items, { id: "pack", slot: "backpack", effects: { inventory_slots: 2 } }],
  };
  const game = newGame();
  assert.equal("backpack" in store(game).character, true);
  const older = store(game);
  delete older.character.backpack;
  assert.equal(unpackGame(older, withPack, LIGHT, makeFloor).character.backpack, null);
  game.character.catalog = withPack;
  game.character.addItem("pack");
  while (game.character.addItem("rope"));
  const saved = store(game);
  const { character } = unpackGame(saved, withPack, LIGHT, makeFloor);
  assert.deepEqual({ ...character }, { ...game.character, catalog: withPack });
  // Its file was deleted since then.
  const without = unpackGame(saved, data, LIGHT, makeFloor).character;
  assert.deepEqual([without.backpack, without.items.length, without.extraItems], [null, character.items.length, 2]);
});

test("a jewel keeps the stat it was found with, and the ones of older games the one they had", () => {
  const withStat = {
    ...data,
    items: [...data.items, { id: "band", slot: "bracelet", effects: { random_roll_bonus: { amount: 1, stats: ["luck", "agility"] } } }],
  };
  const game = newGame();
  game.character.catalog = withStat;
  game.character.addItem("band", 0, "agility");
  const saved = store(game);
  const back = unpackGame(saved, withStat, LIGHT, makeFloor);
  assert.deepEqual({ ...back.character }, { ...game.character, catalog: withStat });
  assert.equal(back.character.jewels.at(-1).stat, "agility");
  delete saved.character.jewels.at(-1).stat;
  const { jewels } = unpackGame(saved, withStat, LIGHT, makeFloor).character;
  assert.deepEqual([jewels.at(-1).stat, jewels.at(-1).effects], ["luck", { roll_bonus: { luck: 1 } }]);
});

test("a jewel keeps the two stats it was found with, and one that changed a single stat gets another", () => {
  const withOther = (other) => ({
    ...data,
    items: [...data.items, { id: "band", slot: "bracelet", effects: { random_roll_bonus: { amount: 1, ...other, stats: ["luck", "agility", "strength"] } } }],
  });
  const lowers = withOther({ other_amount: -1 });
  const game = newGame();
  game.character.catalog = lowers;
  game.character.addItem("band", 0, "agility", "strength");
  const back = unpackGame(store(game), lowers, LIGHT, makeFloor).character.jewels.at(-1);
  assert.deepEqual([back.stat, back.loweredStat, back.effects], ["agility", "strength", { roll_bonus: { agility: 1, strength: -1 } }]);
  // The file did not lower any stat when this one was found.
  game.character.catalog = withOther({});
  game.character.jewels.pop();
  game.character.addItem("band", 0, "agility");
  const older = unpackGame(store(game), lowers, LIGHT, makeFloor).character.jewels.at(-1);
  assert.deepEqual([older.stat, older.loweredStat], ["agility", "luck"]);
});
