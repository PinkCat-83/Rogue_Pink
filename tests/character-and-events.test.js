import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { Character, GENDERS, isValidCreation, randomCreation, toNote } from "../js/core/character.js";
import {
  canHappen, drawOrder, NO_ICON, offerOptions, pickEvent, pickEventItem, playableOptions, resolveOption, returnEvent,
  shuffleOffers, startEvent, successChance, validateChains, validateEvent, validateKeys, validateLoot,
  validateRandomBonuses, validateTiers,
} from "../js/core/events.js";
import { Exploration } from "../js/core/exploration.js";
import { isUseful, useItem, validateUsable } from "../js/core/item-use.js";
import { Journal } from "../js/core/journal.js";
import { Rng } from "../js/core/rng.js";
import { applyItem, leaveExtraItems, playEvents } from "../js/ui/event-player.js";
import { addInterfaceTexts, LANGUAGES } from "../js/ui/i18n.js";
import { effectLines, itemDetails, usableText } from "../js/ui/item-texts.js";
import { CHARACTER } from "../js/ui/character-views.js";
import { GAME_SPRITES, pathsByName } from "../js/ui/sprites.js";
import { tileImages } from "../js/ui/tiles.js";

const read = (path) => JSON.parse(readFileSync(new URL(`../content/${path}`, import.meta.url)));
const settings = read("settings/character.json");
const rules = read("settings/rules.json");
const items = read("items/index.json").map((id) => read(`items/${id}.json`));
const catalog = { traits: read("traits.json"), items, loot: read("loot.json") };
const events = Object.entries(read("events/index.json")).flatMap(([place, ids]) =>
  ids.map((id) => ({ ...read(`events/${place}/${id}.json`), place })));
// Made up here, so changing the events of the game does not break the tests.
const words = { es: "Hola", en: "Hello" };
const written = (more = {}) => ({ label: words, success: { text: words }, failure: { text: words }, ...more });
const zombie = {
  id: "zombie", place: "both", min_floor: 1, options: [
    { id: "do_nothing", result: { health: -30, sanity: -1 } },
    {
      id: "use_fists", attribute_option: true, roll: { stat: "strength", difficulty: 9 }, ...written(),
      with_item: [{
        id: "use_blade", tag: "sharp", ...written({ success: { text: words, gold: 5, lose_item_chance: 0.1 }, failure: { text: words, lose_item_chance: 0.3 } }),
      }],
    },
    {
      id: "outwit", attribute_option: true, roll: { stat: "intelligence", difficulty: 9 }, ...written(),
      with_item: [{ id: "use_holy", tag: "holy", difficulty: 8, ...written() }],
    },
  ],
};
const optionOf = (id) => playableOptions(zombie).find((option) => option.id === id);
// An offer with the first item that fits, as it is resolved.
const choose = ({ option, uses }, index = 0) => ({ option, item: uses[index].item });

const stats = { strength: 2, agility: 5, intelligence: 3, charisma: 3, luck: 0 };
// Always starts with the same items and food, so changing the ones of the game does not break the tests.
const testSettings = {
  ...settings, food: 100, max_food: 200, starting_items: ["rusty_knife", "holy_water"],
};
const create = (traits = ["athletic", "natural_beauty"], more = {}) =>
  new Character({ ...testSettings, ...more }, catalog, { gender: "other", stats, traits }, 2);

// Always rolls the same face; `chance` answers what the test wants.
const fixedRng = (face, chance = false) =>
  ({ int: () => face, chance: () => chance, pick: (list) => list[0] });

test("creation spends every point, with 0 to 5 per stat and two traits, and a gender", () => {
  const traits = ["tidy", "muscular"];
  const gender = "other";
  assert.ok(isValidCreation(settings, { stats, traits, gender }));
  assert.ok(!isValidCreation(settings, { stats: { ...stats, luck: 1 }, traits, gender }));
  assert.ok(!isValidCreation(settings, { stats: { ...stats, agility: 6, luck: -1 }, traits, gender }));
  assert.ok(!isValidCreation(settings, { stats, traits: ["tidy"], gender }));
  assert.ok(!isValidCreation(settings, { stats, traits: ["tidy", "tidy"], gender }));
  assert.ok(!isValidCreation(settings, { stats, traits, gender: null }));
  for (let i = 0; i < 500; i++) {
    assert.ok(isValidCreation(settings, randomCreation(settings, catalog.traits, new Rng(i))));
  }
});

test("the character keeps its name, which is optional, and its gender", () => {
  const make = (identity) => new Character(testSettings, catalog, {
    stats, traits: ["tidy", "muscular"], ...identity,
  }, 2);
  for (const gender of GENDERS) {
    const character = make({ name: "Alba", gender });
    assert.deepEqual([character.name, character.gender], ["Alba", gender]);
  }
  assert.equal(make({ gender: "woman" }).name, "");
  assert.throws(() => make({ name: "Alba" }));
});

test("steps use food first and health afterwards", () => {
  const character = create();
  for (let i = 0; i < 100; i++) character.takeStep();
  assert.deepEqual([character.food, character.health], [0, 150]);
  character.takeStep();
  assert.equal(character.health, 149);
});

test("traits change rolls, slots and light", () => {
  // Read from the trait, so balancing it does not break the test.
  const bonusOf = (id, stat) =>
    catalog.traits.find((trait) => trait.id === id).effects.roll_bonus[stat];
  for (const [id, stat] of [["athletic", "agility"], ["natural_beauty", "charisma"],
    ["muscular", "strength"], ["smart", "intelligence"], ["gambler", "luck"]]) {
    assert.ok(bonusOf(id, stat) > 0);
    assert.equal(create([id, "tidy"]).rollBonus(stat), stats[stat] + bonusOf(id, stat));
  }
  assert.equal(create(["muscular", "tidy"]).inventorySlots, 6);
  const [normal, adapted] = [create(), create(["adapted_eyes", "tidy"])];
  normal.change("light", -5);
  adapted.change("light", -5);
  assert.deepEqual([normal.lightRadius, adapted.lightRadius], [0, 1]);
});

test("traits raise the maximum health and sanity, and the character starts with them full", () => {
  const plain = create();
  assert.deepEqual([plain.health, plain.sanity], [150, 5]);
  const character = create(["religious", "stoic"]);
  assert.deepEqual([character.health, character.sanity], [175, 6]);
  character.change("health", -50);
  character.change("sanity", -3);
  assert.deepEqual([character.change("health", 999), character.change("sanity", 999)], [50, 3]);
  // The food does not start at its maximum.
  assert.deepEqual([character.food, character.highest.food], [100, 200]);
});

test("losing an item that raises a maximum lowers what is over it", () => {
  const character = create(undefined, { starting_items: [] });
  character.catalog = { ...catalog, items: [{ id: "charm", effects: { max_bonus: { health: 10 } } }] };
  character.addItem("charm");
  assert.equal(character.change("health", 99), 10);
  character.removeItem(character.items[0]);
  assert.deepEqual([character.health, character.highest.health], [150, 150]);
});

test("a frugal character spends 10 less food in events, but at least 1", () => {
  const spend = (traits, food) => {
    const character = create(traits);
    resolveOption({ option: { id: "x", result: { food } } }, character, rules, new Rng(1));
    return character.food - 100;
  };
  const frugal = ["frugal", "tidy"];
  assert.deepEqual([-25, -11, -10, -3, -1, 0, 15].map((food) => spend(frugal, food)),
    [-15, -1, -1, -1, -1, 0, 15]);
  assert.equal(spend(undefined, -3), -3);
  const walker = create(frugal);
  walker.takeStep();
  assert.equal(walker.food, 99);
});

test("no trait is repeated, and the game can tell what each one does", () => {
  const ids = catalog.traits.map(({ id }) => id);
  assert.deepEqual(ids.filter((id, index) => ids.indexOf(id) !== index), [], "repeated traits");
  addInterfaceTexts(read("interface.json"));
  for (const { id, effects } of catalog.traits) {
    // Each effect on its own, so one that is misspelled or has no text is noticed.
    for (const [key, value] of Object.entries(effects)) {
      const lines = effectLines({ [key]: value });
      assert.ok(lines.length > 0 && !lines.join().includes("effect."), `${id}: ${key} has no text`);
    }
  }
  const linesOf = (id) => effectLines(catalog.traits.find((trait) => trait.id === id).effects);
  assert.deepEqual(linesOf("stoic"), ["+25 a la vida máxima"]);
  assert.deepEqual(linesOf("religious"), ["+1 a la cordura máxima"]);
});

test("the details of an item tell its category and when its bonus counts", () => {
  addInterfaceTexts(read("interface.json"));
  const texts = read("interface.json");
  for (const { id, tags = [] } of items) {
    for (const tag of tags) assert.ok(texts[`category.${tag}`], `${id}: ${tag} has no text`);
  }
  const { category, lines } = itemDetails({ id: "test", tags: ["sharp"], bonus: 3 });
  assert.equal(category, "Arma de corte");
  assert.deepEqual(lines, ["+3 a tiradas durante eventos compatibles"]);
  assert.equal(itemDetails({ id: "test" }).category, "");
});

test("the inventory and the jewels have limited room", () => {
  const character = create();
  while (character.addItem("rusty_knife"));
  assert.equal(character.items.length, 5);
  const jewels = Object.keys(settings.jewel_slots).map((slot) => ({ id: slot, slot }));
  character.catalog = { ...catalog, items: jewels };
  for (const { id } of jewels) while (character.addItem(id));
  assert.equal(character.jewels.length, 6);
  assert.equal(character.items.length, 5);
});

test("chances follow die + stat + bonus, and are never 0 or 1", () => {
  const character = create();
  const [knife] = character.itemsWithTag("sharp");
  assert.equal(successChance(optionOf("use_fists"), null, character, rules), 0.4);
  assert.equal(successChance(optionOf("use_blade"), knife, character, rules), 0.7);
  const extreme = (difficulty) => ({ roll: { stat: "strength", difficulty } });
  assert.equal(successChance(extreme(99), null, character, rules), 0.1);
  assert.equal(successChance(extreme(-99), null, character, rules), 0.9);
});

test("the risk of an option goes from nearly impossible to confident", () => {
  const event = { id: "test", min_floor: 1, options: [{ id: "a", roll: { stat: "strength" } }] };
  const character = create();
  const bonus = character.rollBonus("strength");
  const levels = [];
  for (let difficulty = bonus + 10; difficulty >= bonus + 2; difficulty--) {
    event.options[0].roll.difficulty = difficulty;
    const [{ option, uses: [{ risk }] }] = offerOptions(event, 1, character, rules);
    levels.push([successChance(option, null, character, rules), risk]);
  }
  assert.deepEqual(levels, [
    [0.1, "nearly_impossible"], [0.2, "desperate"], [0.3, "desperate"],
    [0.4, "risky"], [0.5, "risky"], [0.6, "risky"],
    [0.7, "favorable"], [0.8, "favorable"], [0.9, "confident"],
  ]);
  const texts = read("interface.json");
  for (const { id } of rules.risk_levels) assert.ok(texts[`risk.${id}`], id);
});

test("options that need a missing item are hidden", () => {
  const ids = (character) =>
    offerOptions(zombie, 1, character, rules).map(({ option }) => option.id);
  assert.deepEqual(ids(create()), ["do_nothing", "use_blade", "use_holy"]);
  assert.deepEqual(ids(create(undefined, { starting_items: ["rusty_knife"] })), ["do_nothing", "use_blade", "outwit"]);
  assert.deepEqual(ids(create(undefined, { starting_items: [] })), ["do_nothing", "use_fists", "outwit"]);
  // With an item, the difficulty is its own or, without it, the one of the attribute.
  assert.deepEqual(["use_blade", "use_holy"].map((id) => optionOf(id).roll), [
    { stat: "strength", difficulty: 9 }, { stat: "intelligence", difficulty: 8 }]);
});

test("outcomes change the character and may cost the item", () => {
  const character = create();
  const play = (id, rng) => resolveOption(
    choose(offerOptions(zombie, 1, character, rules).find(({ option }) => option.id === id)),
    character, rules, rng,
  );
  assert.equal(play("do_nothing", fixedRng(1)).outcome, "result");
  assert.deepEqual([character.health, character.sanity], [120, 4]);
  assert.equal(play("use_blade", fixedRng(10)).outcome, "success");
  assert.deepEqual([character.gold, character.items.length], [5, 2]);
  assert.equal(play("use_blade", fixedRng(1, true)).lostItem.id, "rusty_knife");
  assert.equal(character.items.length, 1);
});

test("an item disappears after its last use, even if the event keeps it", () => {
  const character = create();
  const option = { id: "x", roll: { stat: "luck", difficulty: 1 }, success: {}, failure: {} };
  const [knife] = character.itemsWithTag("sharp");
  while (knife.usesLeft > 1) {
    assert.equal(resolveOption({ option, item: knife }, character, rules, fixedRng(5)).lostItem, null);
  }
  assert.equal(resolveOption({ option, item: knife }, character, rules, fixedRng(5)).lostItem, knife);
  assert.equal(character.itemsWithTag("sharp").length, 0);
});

test("resources stay between 0 and their maximum", () => {
  const character = create();
  assert.equal(character.change("health", 20), 0);
  assert.equal(character.change("health", -999), -150);
  assert.ok(character.isDead);
});

test("events only appear between their minimum and maximum floors", () => {
  const floorsOf = (limits) => [1, 2, 3, 4, 5].filter((floor) => pickEvent(
    [{ id: "limited", place: "room", ...limits }], "room", floor, new Map(), new Rng(1),
  ));
  assert.deepEqual(floorsOf({ min_floor: 3 }), [3, 4, 5]);
  assert.deepEqual(floorsOf({ min_floor: 1, max_floor: 3 }), [1, 2, 3]);
  assert.deepEqual(floorsOf({ min_floor: 2, max_floor: 2 }), [2]);
});

test("a wrong maximum floor is reported", () => {
  const problems = (limits) =>
    validateEvent({ ...zombie, ...limits }, settings.stats, catalog).length;
  assert.equal(problems({ min_floor: 1, max_floor: 3 }), 0);
  assert.equal(problems({ min_floor: 3, max_floor: 1 }), 1);
  assert.equal(problems({ min_floor: 1, max_floor: "3" }), 1);
});

test("events do not repeat until all have been seen", () => {
  const timesSeen = new Map();
  const rng = new Rng(1);
  for (let round = 0; round < 3; round++) {
    const inRooms = events.filter(({ place }) => ["room", "both"].includes(place))
      .map((event) => ({ ...event, min_floor: 1, max_floor: undefined }));
    const ids = inRooms.map(() => pickEvent(inRooms, "room", 10, timesSeen, rng).id);
    assert.equal(new Set(ids).size, inRooms.length);
  }
});

test("an event that was picked but did not happen can be picked again", () => {
  const both = ["a", "b"].map((id) => ({ id, place: "room", min_floor: 1 }));
  const timesSeen = new Map();
  const rng = new Rng(1);
  const pick = () => pickEvent(both, "room", 1, timesSeen, rng);
  pick();
  const second = pick();
  returnEvent(second, timesSeen);
  assert.equal(pick(), second);
});

test("the icon of an event is the name of an image, or none", () => {
  const problems = (icon) => validateEvent({ ...zombie, icon }, settings.stats, catalog).length;
  assert.deepEqual([undefined, "zombie", NO_ICON].map(problems), [0, 0, 0]);
  assert.deepEqual([null, "", false].map(problems), [1, 1, 1]);
});

test("each outcome tells whether a persistent event is removed from the map", () => {
  const option = {
    id: "jam",
    roll: { stat: "strength", difficulty: 5 },
    success: { removes_event: true },
    failure: {},
  };
  const removes = (face) =>
    resolveOption({ option, item: null }, create(), rules, fixedRng(face)).removesEvent;
  assert.equal(removes(rules.always_succeeds_on), true);
  assert.equal(removes(rules.always_fails_on), false);

  const problems = (value) => {
    const event = structuredClone(zombie);
    event.persistent_event = true;
    event.options.find(({ id }) => id === "do_nothing").result.removes_event = value;
    return validateEvent(event, settings.stats, catalog).length;
  };
  assert.deepEqual([true, false, "yes"].map(problems), [0, 0, 1]);
});

test("events only happen where they belong", () => {
  const all = ["corridor", "room", "both", "floor_change", "chained"].map((place) => ({ id: place, place, min_floor: 1 }));
  const found = (place) => {
    const timesSeen = new Map();
    const rng = new Rng(1);
    return new Set(Array.from({ length: 20 }, () => pickEvent(all, place, 1, timesSeen, rng).id));
  };
  assert.deepEqual(found("corridor"), new Set(["corridor", "both"]));
  assert.deepEqual(found("room"), new Set(["room", "both"]));
  assert.deepEqual(found("floor_change"), new Set(["floor_change"]));
});

// An event where doing nothing starts `first` and rolling, `success` or `failure`.
const linked = (id, first, { success, failure, ...more } = {}) => ({
  id,
  place: "chained",
  min_floor: 1,
  options: [
    { id: "do_nothing", result: { starts_event: first } },
    { id: "try", roll: { stat: "luck", difficulty: 5 }, success: { starts_event: success }, failure: { starts_event: failure }, ...more },
  ],
});

test("an outcome can start another event", () => {
  const [, option] = linked("door", undefined, { failure: "guard" }).options;
  const startedOn = (face) => resolveOption({ option, item: null }, create(), rules, fixedRng(face)).startedId;
  assert.equal(startedOn(rules.always_succeeds_on), null);
  assert.equal(startedOn(rules.always_fails_on), "guard");

  const all = [linked("guard"), { ...linked("thief"), picks_item: "any" }];
  const start = (id, character = create()) => startEvent(all, id, character, new Rng(1))?.id ?? null;
  assert.deepEqual([start("guard"), start("thief")], ["guard", "thief"]);
  assert.equal(start("thief", create(undefined, { starting_items: [] })), null);

  const problems = (value) => {
    const event = structuredClone(zombie);
    event.options.find(({ id }) => id === "do_nothing").result.starts_event = value;
    return validateEvent(event, settings.stats, catalog).length;
  };
  assert.deepEqual([undefined, "guard", true, null].map(problems), [0, 0, 1, 1]);
});

test("an event started above its first floor is not easier", () => {
  const event = { ...linked("guard"), min_floor: 5 };
  assert.deepEqual([1, 4, 5, 6].map((floor) =>
    offerOptions(event, floor, create(), rules)[1].option.roll.difficulty), [5, 5, 5, 6]);
});

test("events that start unknown events, or that never end, are reported", () => {
  const both = (id) => ({ success: id, failure: id });
  assert.deepEqual(validateChains([linked("a", "b"), linked("b", "a")]), []);
  // The only way out of the first one is through the second one.
  assert.deepEqual(validateChains([linked("a", "b", both("b")), linked("b", "a", { success: "a" })]), []);
  assert.deepEqual(validateChains([linked("a", "a", { success: "a" })]), []);
  assert.deepEqual(validateChains([linked("a", "lost")]), ["a: do_nothing: unknown event lost"]);
  assert.equal(validateChains([linked("a", "a", both("a"))]).length, 1);
  assert.equal(validateChains([linked("a", "b", both("a")), linked("b", "a", both("a"))]).length, 2);
  // The player may not have what the way out needs.
  assert.equal(validateChains([linked("a", "a", { requires: { gold: 5 } })]).length, 1);
});

test("options are shuffled, but doing nothing is always the first", () => {
  const offers = ["fight", "do_nothing", "run", "hide"].map((id) => ({ option: { id } }));
  const orders = new Set();
  for (let seed = 0; seed < 200; seed++) {
    const [first, ...others] = shuffleOffers(offers, new Rng(seed)).map(({ option }) => option.id);
    assert.equal(first, "do_nothing");
    assert.deepEqual([...others].sort(), ["fight", "hide", "run"]);
    orders.add(others.join());
  }
  assert.equal(orders.size, 6);
});

// An event with an attribute option for each stat, but only the ones of `writtenStats` have their
// texts, and these specific options. `withItem` is { stat: the categories that it admits }.
const drawnEvent = (writtenStats, specific, { withItem = {}, ...more } = {}) => ({
  id: "test", place: "room", min_floor: 1, ...more, options: [
    { id: "do_nothing", result: {} },
    ...Object.keys(stats).map((stat) => ({
      id: stat, attribute_option: true, roll: { stat, difficulty: 6 },
      ...(writtenStats.includes(stat) ? written() : { label: {}, success: { text: {} }, failure: { text: {} } }),
      ...(withItem[stat] && { with_item: withItem[stat].map((tag) => ({ id: `${stat}_${tag}`, tag, ...written() })) }),
    })),
    ...specific.map(([id, requires]) => ({ id, ...(requires && { requires }), result: {} })),
  ],
});
// The ids that are offered with each seed.
const draws = (event, character, count = 500) => Array.from({ length: count }, (_, seed) => {
  const rng = new Rng(seed);
  return offerOptions(drawOrder(event, rng), 1, character, rules).map(({ option }) => option.id);
});
const allStats = Object.keys(stats);

test("without items to use, an event offers doing nothing, 2 attributes and 2 specific options", () => {
  const event = drawnEvent(["strength", "agility", "luck"], [["a"], ["b"], ["c"], ["d"], ["e"], ["f"]]);
  assert.deepEqual(validateEvent(event, settings.stats, catalog), []);
  const count = {};
  for (const ids of draws(event, create(), 3000)) {
    assert.equal(ids.length, 5);
    assert.equal(new Set(ids).size, 5);
    assert.equal(ids.filter((id) => id === "do_nothing").length, 1);
    assert.equal(ids.filter((id) => allStats.includes(id)).length, 2);
    for (const id of ids) count[id] = (count[id] ?? 0) + 1;
  }
  // The ones without texts never come out, and the rest are equally likely.
  assert.deepEqual(Object.keys(count).sort(),
    ["a", "agility", "b", "c", "d", "do_nothing", "e", "f", "luck", "strength"]);
  for (const id of ["strength", "agility", "luck"]) assert.ok(Math.abs(count[id] / 3000 - 2 / 3) < 0.04, id);
  for (const id of ["a", "b", "c", "d", "e", "f"]) assert.ok(Math.abs(count[id] / 3000 - 1 / 3) < 0.04, id);
});

test("an event with few options offers the ones there are", () => {
  for (const ids of draws(drawnEvent(["luck"], [["a"]]), create(), 20)) {
    assert.deepEqual([...ids].sort(), ["a", "do_nothing", "luck"]);
  }
  assert.equal(draws(drawnEvent([], [["a"], ["b"], ["c"]]), create(), 1)[0].length, 3);
});

test("every option that uses a carried item comes out, and the rest depend on how many there are", () => {
  // The items that are carried, the ones of the options and how many attributes come out without item.
  const check = (starting_items, withItem, expected, without) => {
    const used = expected.map((id) => id.split("_")[0]);
    const seen = new Set();
    for (const ids of draws(drawnEvent(allStats, [["a"], ["b"], ["c"]], { withItem }), create(undefined, { starting_items }), 200)) {
      assert.deepEqual(ids.filter((id) => id.includes("_") && id !== "do_nothing").sort(), expected);
      const attributes = ids.filter((id) => allStats.includes(id));
      assert.equal(attributes.length, without);
      attributes.forEach((id) => seen.add(id));
      assert.equal(ids.filter((id) => ["a", "b", "c"].includes(id)).length, 2);
    }
    // An attribute that uses an item does not come out without it, and any other can.
    assert.deepEqual([...seen].sort(), without === 0 ? [] : allStats.filter((stat) => !used.includes(stat)).sort());
  };
  const sharp = ["sharp"];
  check(["torch"], { agility: sharp }, [], 2);
  check(["rusty_knife"], { agility: sharp }, ["agility_sharp"], 2);
  check(["rusty_knife", "torch"], { agility: sharp, luck: ["fire"] }, ["agility_sharp", "luck_fire"], 1);
  // Each category of the same attribute has its own option.
  check(["rusty_knife", "torch"], { agility: ["sharp", "fire"] }, ["agility_fire", "agility_sharp"], 1);
  check(["rusty_knife"], Object.fromEntries(allStats.map((stat) => [stat, sharp])), allStats.map((stat) => `${stat}_sharp`).sort(), 0);
});

test("several items for the same option are a single one, and the player chooses among them", () => {
  const event = drawnEvent(allStats, [["cut", { tag: "sharp" }]], { withItem: { agility: ["sharp"] } });
  const character = create(undefined, { starting_items: ["rusty_knife", "hatchet", "torch"] });
  const offers = offerOptions(event, 1, character, rules);
  for (const id of ["agility_sharp", "cut"]) {
    const [offer, ...others] = offers.filter(({ option }) => option.id === id);
    assert.equal(others.length, 0);
    assert.deepEqual(offer.uses.map(({ item }) => item.id), ["rusty_knife", "hatchet"]);
  }
  // Only the chosen one wears out, and each one has its own risk.
  const strong = offers.find(({ option }) => option.id === "agility_sharp");
  const [knife, hatchet] = strong.uses.map(({ item }) => item);
  const uses = [knife.usesLeft, hatchet.usesLeft];
  resolveOption(choose(strong, 1), character, rules, fixedRng(5));
  assert.deepEqual([knife.usesLeft, hatchet.usesLeft], [uses[0], uses[1] - 1]);
  const hard = structuredClone(event);
  hard.options.find(({ id }) => id === "agility").roll.difficulty = stats.agility + 11 + knife.bonus;
  const risky = offerOptions(hard, 1, create(["tidy", "stoic"], { starting_items: ["rusty_knife", "hatchet"] }), rules)
    .find(({ option }) => option.id === "agility_sharp");
  assert.deepEqual(risky.uses.map(({ risk }) => risk), ["nearly_impossible", "nearly_impossible"]);
  hard.options.find(({ id }) => id === "agility").roll.difficulty -= 1;
  const [first, second] = offerOptions(hard, 1, create(["tidy", "stoic"], { starting_items: ["rusty_knife", "hatchet"] }), rules)
    .find(({ option }) => option.id === "agility_sharp").uses;
  assert.deepEqual([first.risk, second.risk], ["nearly_impossible", "desperate"]);
});

test("a specific option is drawn among the ones whose item or gold the character has", () => {
  // The character carries something sharp and something holy, and no gold.
  const event = drawnEvent(allStats, [["a"], ["b"], ["blade", { tag: "sharp" }], ["climb", { tag: "rope" }], ["pay", { gold: 5 }]]);
  const character = create();
  const seen = new Set(draws(event, character).flat());
  assert.ok(!seen.has("climb") && !seen.has("pay") && ["a", "b", "blade"].every((id) => seen.has(id)));
  character.gold = 5;
  assert.ok(draws(event, character).flat().includes("pay"));
});

test("an attribute can have texts only with an item", () => {
  const event = drawnEvent(["luck"], [], { withItem: { strength: ["sharp", "rope"] } });
  assert.deepEqual(validateEvent(event, settings.stats, catalog), []);
  assert.deepEqual(draws(event, create(), 1)[0].sort(), ["do_nothing", "luck", "strength_sharp"]);
  assert.deepEqual(draws(event, create(undefined, { starting_items: [] }), 1)[0].sort(), ["do_nothing", "luck"]);
  // One without all of its texts does not come out.
  event.options.find(({ id }) => id === "strength").with_item[0].failure.text = [words, {}];
  assert.deepEqual(draws(event, create(), 1)[0].sort(), ["do_nothing", "luck"]);
});

test("a persistent event offers the same options on every visit, unless what is carried changes", () => {
  const event = drawnEvent(allStats, [["a"], ["b"], ["c"]], { persistent_event: true, withItem: { luck: ["rope"] } });
  for (let seed = 0; seed < 50; seed++) {
    const rng = new Rng(seed);
    const character = create();
    const drawn = drawOrder(event, rng);
    const visit = () => offerOptions(drawn, 1, character, rules).map(({ option }) => option.id).sort();
    const first = visit();
    for (let i = 0; i < 5; i++) assert.deepEqual(visit(), first);
    character.addItem("rope");
    const withRope = visit();
    assert.ok(withRope.includes("luck_rope") && !withRope.includes("luck"));
    // The rest stay, but luck, if it had come out, leaves its place to the next one.
    assert.ok(first.filter((id) => id !== "luck").every((id) => withRope.includes(id)));
    character.removeItem(character.items.at(-1));
    assert.deepEqual(visit(), first);
  }
  // The event of the game keeps the order of its file.
  assert.equal(event.options[0].id, "do_nothing");
});

test("mistakes in attribute options are reported", () => {
  const problems = (change, statsOn = ["luck"], specific = [["a"]]) => {
    const event = drawnEvent(statsOn, specific);
    change(Object.fromEntries(event.options.map((option) => [option.id, option])));
    return validateEvent(event, settings.stats, catalog).length;
  };
  const nothing = () => {};
  const many = ["a", "b", "c", "d", "e", "f"].map((id) => [id]);
  assert.equal(problems(nothing), 0);
  assert.equal(problems(nothing, ["luck"], []), 0);
  assert.equal(problems(nothing, [], []), 1);
  assert.equal(problems(nothing, ["luck"], many), 0);
  assert.equal(problems(nothing, [], many), 0);
  assert.equal(problems(({ luck }) => { luck.roll.stat = "strength"; }), 1);
  assert.equal(problems(({ luck }) => { luck.requires = { gold: 5 }; }), 1);
  assert.equal(problems(({ luck }) => { delete luck.roll; luck.result = {}; }), 1);
  const admit = (...versions) => ({ luck }) => { luck.with_item = versions; };
  const blade = { id: "blade", tag: "sharp", ...written() };
  assert.equal(problems(admit(blade)), 0);
  assert.equal(problems(admit({ ...blade, tag: "nope" })), 1);
  // Jewels are worn, not carried.
  assert.equal(problems(admit({ ...blade, tag: "jewel" })), 1);
  assert.equal(problems(admit(blade, { ...blade, id: "other" })), 1);
  assert.equal(problems(admit({ ...blade, id: undefined })), 1);
  assert.equal(problems(admit({ ...blade, id: "a" })), 1);
  assert.equal(problems(admit({ ...blade, requires: { gold: 5 } })), 1);
  assert.equal(problems(admit({ ...blade, difficulty: "8" })), 1);
  assert.equal(problems(admit({ ...blade, success: { text: words, foood: 5 } })), 1);
  assert.equal(problems(({ a }) => { a.with_item = [blade]; }), 1);
  // One without its texts may be half made.
  assert.equal(problems(({ strength }) => { delete strength.success; }), 0);
});

test("events about an item only happen when the character carries one that fits", () => {
  const character = create();
  const about = (picks_item) => ({ picks_item });
  assert.ok(canHappen({}, character));
  assert.equal(pickEventItem({}, character, new Rng(1)), null);
  assert.deepEqual(["any", "sharp", "rope"].map((tag) => canHappen(about(tag), character)), [true, true, false]);
  const picked = (tag) => new Set(Array.from({ length: 50 }, (_, seed) =>
    pickEventItem(about(tag), character, new Rng(seed)).id));
  assert.deepEqual(picked("any"), new Set(["rusty_knife", "holy_water"]));
  assert.deepEqual(picked("sharp"), new Set(["rusty_knife"]));
  for (const item of [...character.items]) character.removeItem(item);
  assert.ok(!canHappen(about("any"), character));
});

test("an item can be traded for a different one, and is not used by the event", () => {
  const event = {
    place: "room", min_floor: 1, picks_item: "any", options: [
      { id: "do_nothing", result: {} },
      { id: "trade", result: { lose_item_chance: 1, gain_item: ["crowbar", { tag: "rope" }, { tag: "sharp" }] } },
      { id: "steal", roll: { stat: "luck", difficulty: 5 }, success: {}, failure: {} },
    ],
  };
  assert.deepEqual(validateEvent(event, settings.stats, catalog), []);
  const found = new Set();
  for (let seed = 0; seed < 100; seed++) {
    const character = create();
    character.addItem("crowbar");
    const crowbar = character.items.at(-1);
    const uses = crowbar.usesLeft;
    const [nothing, trade, steal] = offerOptions(event, 1, character, rules);
    // Neither helps with the roll nor wears out.
    assert.deepEqual(steal.uses.map(({ item }) => item), [null]);
    resolveOption(choose(steal), character, rules, new Rng(seed), crowbar);
    resolveOption(choose(nothing), character, rules, new Rng(seed), crowbar);
    assert.equal(crowbar.usesLeft, uses);
    const { lostItem, foundItem } = resolveOption(choose(trade), character, rules, new Rng(seed), crowbar);
    assert.equal(lostItem, crowbar);
    assert.ok(!character.items.includes(crowbar));
    found.add(foundItem.id);
  }
  assert.ok(!found.has("crowbar") && found.has("rope") && found.has("rusty_knife"), [...found].join());
});

test("mistakes in the item of an event are reported", () => {
  const problems = (more) => validateEvent({ ...zombie, ...more }, settings.stats, catalog).length;
  const options = zombie.options.map(({ with_item, ...option }) => option);
  assert.equal(problems({ options, picks_item: "any" }), 0);
  assert.equal(problems({ options, picks_item: "nope" }), 1);
  // Jewels are worn, not carried.
  assert.equal(problems({ options, picks_item: "jewel" }), 1);
  assert.ok(problems({ picks_item: "any" }) > 0);
});

test("every floor has events for every place", () => {
  // Without items, the events about one do not happen.
  const always = events.filter((event) => event.picks_item === undefined);
  for (let floor = 1; floor <= rules.last_floor; floor++) {
    for (const place of ["corridor", "room", "floor_change"]) {
      const event = pickEvent(always, place, floor, new Map(), new Rng(1));
      assert.ok(event, `no ${place} event for floor ${floor}`);
    }
  }
});

test("events get harder every two floors, by 5 at most", () => {
  const event = {
    min_floor: 1,
    options: [{ id: "fight", roll: { stat: "strength", difficulty: 8 }, success: {}, failure: {} }],
  };
  const difficultyOn = (floor) =>
    offerOptions(event, floor, create(), rules)[0].option.roll.difficulty;
  assert.deepEqual(
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(difficultyOn), [8, 9, 9, 10, 10, 11, 11, 12, 12, 13],
  );
  assert.equal(difficultyOn(20), 13);
});

test("rolls are harder below the first floor of the event", () => {
  const event = {
    min_floor: 4,
    options: [
      { id: "do_nothing", result: {} },
      { id: "fight", roll: { stat: "strength", difficulty: 6 }, success: {}, failure: {} },
    ],
  };
  const character = create();
  const fightOn = (floor) => offerOptions(event, floor, character, rules)[1];
  assert.deepEqual(
    [4, 5, 6, 7, 10].map((floor) => fightOn(floor).option.roll.difficulty), [6, 7, 7, 8, 9],
  );
  // What the player is told counts the extra difficulty, and so does the roll.
  assert.notEqual(fightOn(4).uses[0].risk, fightOn(10).uses[0].risk);
  const face = 6 - character.rollBonus("strength");
  const outcomeOn = (floor) =>
    resolveOption(choose(fightOn(floor)), character, rules, fixedRng(face)).outcome;
  assert.deepEqual([outcomeOn(4), outcomeOn(5)], ["success", "failure"]);
  assert.equal(event.options[1].roll.difficulty, 6);
});

test("options that cost gold are hidden without it", () => {
  const event = { options: [{ id: "buy", requires: { gold: 5 }, result: { gold: -5 } }] };
  const character = create();
  assert.equal(offerOptions(event, 1, character, rules).length, 0);
  character.change("gold", 5);
  assert.equal(offerOptions(event, 1, character, rules).length, 1);
});

test("found items are taken only if they fit", () => {
  const find = (character, id) =>
    resolveOption({ option: { result: { gain_item: [id] } }, item: null }, character, rules, new Rng(1));
  const character = create();
  for (let i = 0; i < 3; i++) assert.equal(find(character, "rope").hasRoom, true);
  assert.deepEqual([find(character, "crowbar").hasRoom, character.items.length], [false, 5]);
  assert.equal(character.rivalsOf("crowbar").length, 5);
  // Used up to make room for a new item, which keeps the uses that it has left.
  const found = character.makeItem("crowbar");
  found.usesLeft = 1;
  assert.equal(character.placeItem(found), false);
  character.removeItem(character.items[0]);
  assert.equal(character.placeItem(found), true);
  assert.equal(character.items.at(-1).usesLeft, 1);
  character.catalog = { ...catalog, items: [{ id: "ring", slot: "ring", effects: { roll_bonus: { luck: 1 } } }] };
  assert.equal(find(character, "ring").hasRoom, true);
  assert.equal(character.rollBonus("luck"), stats.luck + 1);
  character.removeItem(character.jewels[0]);
  assert.equal(character.rollBonus("luck"), stats.luck);
});

const randomRing = (bonus, effects = {}) =>
  ({ id: "ring", slot: "ring", effects: { random_roll_bonus: bonus, ...effects } });

test("a jewel can raise a stat drawn when it is found, always by the same amount", () => {
  const ring = randomRing({ amount: 2, stats: ["luck", "strength"] }, { light_radius: 1, roll_bonus: { luck: 1 } });
  const rng = new Rng(1);
  const count = { luck: 0, strength: 0 };
  for (let i = 0; i < 1000; i++) {
    const character = create();
    character.catalog = { ...catalog, items: [ring] };
    const agility = character.rollBonus("agility");
    const { foundItem } = resolveOption({ option: { result: { gain_item: ["ring"] } }, item: null }, character, rules, rng);
    const { stat } = foundItem;
    count[stat]++;
    assert.equal(character.jewels[0].stat, stat);
    assert.equal(character.rollBonus("luck"), stats.luck + (stat === "luck" ? 3 : 1));
    assert.equal(character.rollBonus("strength"), stats.strength + (stat === "strength" ? 2 : 0));
    assert.equal(character.rollBonus("agility"), agility);
    assert.equal(character.jewels[0].effects.light_radius, 1);
  }
  assert.ok(Math.min(count.luck, count.strength) > 430, JSON.stringify(count));
  // The file is not changed.
  assert.deepEqual(ring.effects.roll_bonus, { luck: 1 });
});

test("the name of a jewel tells its random stat", () => {
  const interfaceTexts = read("interface.json");
  addInterfaceTexts({ ...interfaceTexts, "item.ring": { es: "anillo" } });
  const character = create();
  character.catalog = { ...catalog, items: [randomRing({ amount: 1, stats: ["luck", "strength"] })] };
  const { title, lines } = itemDetails(character.makeItem("ring", 0, "strength"));
  assert.deepEqual([title, lines], ["Anillo de fuerza", ["+1 a las tiradas de fuerza"]]);
});

test("a jewel can change two stats, which are never the same one", () => {
  const make = (other_amount) => {
    const character = create();
    character.catalog = { ...catalog, items: [randomRing({ amount: 2, other_amount, stats: settings.stats })] };
    return character;
  };
  const rng = new Rng(1);
  const pairs = new Set();
  for (let i = 0; i < 500; i++) {
    const character = make(1);
    const { foundItem } = resolveOption({ option: { result: { gain_item: ["ring"] } }, item: null }, character, rules, rng);
    const { stat, otherStat } = foundItem;
    pairs.add(`${stat} ${otherStat}`);
    assert.deepEqual(character.jewels[0].effects.roll_bonus, { [stat]: 2, [otherStat]: 1 });
    assert.deepEqual(toNote(character.jewels[0]), foundItem);
  }
  assert.equal(pairs.size, settings.stats.length * (settings.stats.length - 1));
  // What goes down is not in the name.
  addInterfaceTexts({ ...read("interface.json"), "item.ring": { es: "anillo" } });
  const named = (other_amount, other) => itemDetails(make(other_amount).makeItem("ring", 0, "strength", other));
  assert.equal(named(1, "luck").title, "Anillo de fuerza y suerte");
  assert.equal(named(1, "intelligence").title, "Anillo de fuerza e inteligencia");
  const { title, lines } = named(-1, "luck");
  assert.deepEqual([title, lines], ["Anillo de fuerza", ["+2 a las tiradas de fuerza", "−1 a las tiradas de suerte"]]);
  // Without the stats, or with the same one twice, it gets two different ones anyway.
  assert.deepEqual(make(-1).makeItem("ring").effects.roll_bonus, { strength: 2, agility: -1 });
  assert.deepEqual(make(-1).makeItem("ring", 0, "luck", "luck").effects.roll_bonus, { luck: 2, strength: -1 });
});

test("mistakes in the random stat of an item are reported", () => {
  const problems = (bonus) => validateRandomBonuses([randomRing(bonus)], settings.stats).length;
  assert.equal(problems({ amount: 1, stats: ["luck", "strength"] }), 0);
  assert.equal(problems({ amount: 0, stats: ["luck"] }), 1);
  assert.equal(problems({ stats: ["luck", "luck"] }), 2);
  assert.equal(problems({ amount: 1, stats: [] }), 1);
  assert.equal(problems({ amount: 1, stats: ["beauty"] }), 1);
  assert.equal(problems(null), 2);
  assert.equal(problems({ amount: 1, other_amount: -1, stats: ["luck", "strength"] }), 0);
  assert.equal(problems({ amount: 1, other_amount: 0, stats: ["luck", "strength"] }), 1);
  assert.equal(problems({ amount: -1, other_amount: 1, stats: ["luck", "strength"] }), 1);
  assert.equal(problems({ amount: 1, other_amount: 1, stats: ["luck"] }), 1);
  assert.deepEqual(validateRandomBonuses(items, settings.stats), []);
});

test("a category gives any of its items, and can be mixed with single items", () => {
  const sharp = catalog.items.filter((item) => item.tags?.includes("sharp") && !item.only_by_name).map(({ id }) => id);
  // With every tier as likely, so the rarest items come out too.
  const even = { ...rules, tiers: rules.tiers.map((tier) => ({ ...tier, weight: 1 })) };
  const found = (gainItem) => {
    const rng = new Rng(1);
    const option = { result: { gain_item: gainItem } };
    return Array.from({ length: 300 }, () =>
      resolveOption({ option, item: null }, create(), even, rng).foundItem.id);
  };
  assert.ok(sharp.length > 1);
  assert.deepEqual(new Set(found({ tag: "sharp" })), new Set(sharp));
  const mixed = found([{ tag: "sharp" }, "torch"]);
  assert.deepEqual(new Set(mixed), new Set([...sharp, "torch"]));
  // Each entry is as likely as the others, however many items it has.
  const torches = mixed.filter((id) => id === "torch").length;
  assert.ok(torches > 110 && torches < 190, `${torches} torches`);
});

test("inside a category, items of higher tiers are found less often", () => {
  const items = [
    { id: "knife", tags: ["blade"] },
    { id: "magic_sword", tags: ["blade"], tier: 3 },
  ];
  const character = create();
  character.catalog = { ...catalog, items };
  character.settings = { ...settings, inventory_slots: Infinity };
  const rng = new Rng(1);
  const option = { result: { gain_item: { tag: "blade" } } };
  const custom = { ...rules, tiers: [{ tier: 1, weight: 90 }, { tier: 3, weight: 10 }] };
  const found = Array.from({ length: 2000 }, () =>
    resolveOption({ option, item: null }, character, custom, rng).foundItem.id);
  const swords = found.filter((id) => id === "magic_sword").length;
  assert.ok(swords > 150 && swords < 250, `${swords} swords`);
});

test("food can go over its starting value, up to its maximum", () => {
  const character = create();
  assert.equal(character.food, 100);
  assert.equal(character.change("food", 15), 15);
  assert.equal(character.change("food", 500), 85);
  assert.equal(character.food, 200);
  assert.equal(character.change("health", 10), 0);
});

const potionItems = [
  { id: "potion", usable: { health: [30, 40] } },
  { id: "flask", max_uses: 2, usable: { health: 10, sanity: -1 } },
  { id: "poison", usable: { health: -500 } },
  { id: "tome", tags: ["book"], max_uses: 2, usable: { luck: 1 }, spent_on_use: true },
];
const createWith = (id) => {
  const character = create(undefined, { starting_items: [] });
  character.catalog = { ...catalog, items: potionItems };
  character.addItem(id);
  return { character, item: character.items[0] };
};

test("a usable item changes resources and is gone after its last use", () => {
  const amounts = new Set();
  const rng = new Rng(1);
  for (let i = 0; i < 300; i++) {
    const { character, item } = createWith("potion");
    character.change("health", -50);
    const { changes, isSpent } = useItem(item, character, rng);
    amounts.add(changes[0].amount);
    assert.deepEqual([isSpent, character.items.length, changes.length], [true, 0, 1]);
    assert.equal(changes[0].total, character.health);
  }
  assert.deepEqual([Math.min(...amounts), Math.max(...amounts), amounts.size], [30, 40, 11]);

  const { character, item } = createWith("flask");
  character.change("health", -50);
  assert.equal(useItem(item, character, rng).isSpent, false);
  assert.deepEqual([character.health, character.sanity, item.usesLeft], [110, 4, 1]);
  assert.equal(useItem(item, character, rng).isSpent, true);
  assert.equal(character.items.length, 0);
});

test("an item with spent_on_use is gone when it is used, even with uses left", () => {
  const { character, item } = createWith("tome");
  assert.equal(item.usesLeft, 2);
  const { changes, isSpent } = useItem(item, character, new Rng("tome"));
  assert.deepEqual([isSpent, item.usesLeft, character.items.length], [true, 0, 0]);
  assert.deepEqual(changes.map(({ resource, amount }) => [resource, amount]), [["luck", 1]]);
});

test("events take only one use of an item with spent_on_use", () => {
  const { character, item } = createWith("tome");
  resolveOption({ option: { id: "read", result: {} }, item }, character, rules, new Rng(1));
  assert.deepEqual([item.usesLeft, character.items.length], [1, 1]);
});

test("a usable item is useful only if something it gives is not full", () => {
  const { character, item } = createWith("flask");
  assert.equal(isUseful(item, character), false);
  character.change("sanity", -1);
  assert.equal(isUseful(item, character), false);
  character.change("health", -1);
  assert.equal(isUseful(item, character), true);
  assert.equal(isUseful({ usable: { gold: 5 } }, character), true);
  assert.equal(isUseful({ usable: { health: -5 } }, create()), true);
});

test("events and items can change stats for good, but never below 0", () => {
  const character = create();
  const bonusBefore = character.rollBonus("agility");
  const option = { result: { strength: -9, agility: [2, 2], gold: 1 } };
  const { changes } = resolveOption({ option, item: null }, character, rules, new Rng(1));
  assert.deepEqual(changes, [
    { resource: "gold", amount: 1, total: 1 },
    { resource: "strength", amount: -2, total: 0 },
    { resource: "agility", amount: 2, total: 7 },
  ]);
  assert.equal(character.rollBonus("agility"), bonusBefore + 2);
  // The numbers that the character was created with are not touched.
  assert.deepEqual([stats.strength, stats.agility], [2, 5]);
  const event = { ...zombie, options: [zombie.options[0], { id: "pray", result: { luck: 1 } }] };
  assert.deepEqual(validateEvent(event, settings.stats, catalog), []);
  assert.equal(isUseful({ usable: { luck: 1 } }, character), true);
});

test("an item with several results gives one of them, following their chances", () => {
  const rng = new Rng(1);
  const count = { strength: 0, health: 0, nothing: 0 };
  for (let i = 0; i < 3000; i++) {
    const character = create();
    const item = { usable: [{ chance: 50, strength: 1 }, { chance: 20, health: [-9, -5] }], usesLeft: Infinity };
    assert.equal(isUseful(item, character), true);
    const { result, changes, isSpent } = useItem(item, character, rng);
    assert.equal(isSpent, true);
    assert.equal(changes.length, result < 0 ? 0 : 1);
    count[changes[0]?.resource ?? "nothing"]++;
    if (result === 0) assert.equal(character.stats.strength, 3);
  }
  assert.ok(Math.abs(count.strength / 3000 - 0.5) < 0.04, `${count.strength} times strength`);
  assert.ok(Math.abs(count.nothing / 3000 - 0.3) < 0.04, `${count.nothing} times nothing`);
});

test("mistakes in usable items are reported", () => {
  assert.deepEqual(validateUsable([...catalog.items, ...potionItems], settings.stats), []);
  for (const usable of [true, null, {}, [5], { health: [40, 30] }, { health: "5" }, { healht: 5 },
    { chance: 5, health: 5 }, [{ health: 5 }], [{ chance: 60, luck: 1 }, { chance: 60, luck: 1 }], [{ chance: 5, luk: 1 }],
    { random_stats: {} }, { random_stats: { raise: -1 } }, { random_stats: { up: 1 } }, { random_stats: 2 },
    { replaces_light: "x" }, { replaces_light: "none" }, { shows_chances: false }, { becomes: "y" }]) {
    assert.equal(validateUsable([{ id: "x", usable }], settings.stats).length, 1, JSON.stringify(usable));
  }
  for (const item of [{ usable: { luck: 1 }, spent_on_use: 1 }, { spent_on_use: true }]) {
    assert.equal(validateUsable([{ id: "x", ...item }], settings.stats).length, 1, JSON.stringify(item));
  }
});

test("using an item can raise a random stat and lower another one, never the same", () => {
  const rng = new Rng("random stats");
  const seen = { raised: new Set(), lowered: new Set() };
  for (let i = 0; i < 300; i++) {
    const character = create();
    const { changes } = useItem({ usable: { random_stats: { raise: 2, lower: 1 } }, usesLeft: 1 }, character, rng);
    // They follow the order of the stats.
    const [raised, lowered] = [...changes].sort((a, b) => b.amount - a.amount);
    assert.deepEqual([changes.length, raised.amount, lowered.amount], [2, 2, -1]);
    assert.equal(raised.total, stats[raised.resource] + 2);
    seen.raised.add(raised.resource);
    seen.lowered.add(lowered.resource);
  }
  assert.equal(seen.raised.size, 5);
  // Luck is 0 already, so it is never the one that goes down.
  assert.deepEqual([...seen.lowered].sort(), ["agility", "charisma", "intelligence", "strength"]);
  const character = create();
  for (const stat of Object.keys(stats)) character.change(stat, -9);
  assert.deepEqual(useItem({ usable: { random_stats: { lower: 1 } }, usesLeft: 1 }, character, rng).changes, []);
});

test("using an item can change the light for a new torch, even without any", () => {
  const lantern = { id: "lantern", slot: "light", effects: { light_radius: 2 }, usable: { replaces_light: "torch" }, max_uses: 3 };
  const book = { usable: { replaces_light: "torch" }, usesLeft: 1 };
  const withLight = (id) => {
    const character = create();
    character.catalog = { ...catalog, items: [...items, lantern] };
    if (id) character.addItem(id);
    return character;
  };
  const fullUses = items.find(({ id }) => id === "torch").max_uses;
  for (const id of ["lantern", "torch", null]) {
    const character = withLight(id);
    const before = character.lightSource;
    if (before) before.usesLeft = 1;
    assert.equal(isUseful(book, character), true);
    const { lostItem, foundItem } = useItem({ ...book }, character, new Rng(1));
    assert.deepEqual([lostItem, foundItem], [before, { id: "torch", variation: 0 }]);
    assert.deepEqual([character.lightSource.id, character.lightSource.usesLeft], ["torch", fullUses]);
  }
  // The light source can be the item that is used.
  const character = withLight("lantern");
  assert.equal(useItem(character.lightSource, character, new Rng(1)).lostItem.id, "lantern");
  assert.equal(character.lightSource.id, "torch");
});

test("using an item can show the real chances for the rest of the adventure", async () => {
  const character = create();
  const game = { ...gameWith(character, null), showsRisk: true };
  const hintsOf = async (more = {}) => {
    const scene = answering(0, 0);
    await playEvents(zombie, { ...game, scene, offer: () => [zombie.options[0], optionOf("use_fists")].map((option) => ({
      option, uses: option.roll ? [0.7, 0.4].map((chance) => ({ item: null, risk: "risky", chance })) : [{ item: null, risk: null, chance: null }],
    })), ...more });
    return scene.asked[0].choices.map(({ hint }) => hint);
  };
  assert.deepEqual(await hintsOf(), ["", "Arriesgado"]);
  const item = { id: "rope", usable: { shows_chances: true }, usesLeft: 1 };
  assert.equal(isUseful(item, character), true);
  assert.equal(applyItem(item, game).scene.notes.length, 0);
  assert.equal(character.seesChances, true);
  assert.deepEqual(await hintsOf(), ["", "40 % – 70 %"]);
  // Turning the risk off on the title screen also hides them.
  assert.deepEqual(await hintsOf({ showsRisk: false }), [null, null]);
  // Once is enough.
  assert.equal(isUseful(item, character), false);
  assert.equal(useItem({ ...item, usesLeft: 1 }, character, new Rng(1)).showsChances, false);
  // The chance that is shown is the one of the roll.
  for (const { option, uses } of offerOptions(zombie, 1, character, rules)) {
    for (const { item: used, chance } of uses) {
      assert.equal(chance, option.roll ? successChance(option, used, character, rules) : null);
    }
  }
});

test("the effects of using an item go with the chances of its results", () => {
  const all = { health: 42, food: 42, gold: 42 };
  const answers = [{ chance: 90, ...all }, { chance: 10, ...all, shows_chances: true }];
  const light = { replaces_light: "torch" };
  const cursed = [
    { chance: 75, ...light, random_stats: { raise: 2, lower: 1 } },
    { chance: 25, ...light, random_stats: { raise: 1, lower: 1 } },
  ];
  const catalogItems = [...items, { id: "answers", usable: answers }, { id: "cursed", usable: cursed }];
  assert.deepEqual(validateUsable(catalogItems, settings.stats), []);
  const rng = new Rng("books");
  let shown = 0;
  let raisedByTwo = 0;
  for (let i = 0; i < 2000; i++) {
    const reader = create();
    shown += useItem({ usable: answers, usesLeft: 1 }, reader, rng).showsChances;
    assert.equal(reader.gold, 42);
    const unlucky = create();
    const { changes } = useItem({ usable: cursed, usesLeft: 1 }, unlucky, rng);
    assert.equal(unlucky.lightSource.id, "torch");
    raisedByTwo += changes.some(({ amount }) => amount === 2);
  }
  assert.ok(Math.abs(shown / 2000 - 0.1) < 0.03, `${shown} times shown`);
  assert.ok(Math.abs(raisedByTwo / 2000 - 0.75) < 0.04, `${raisedByTwo} times 2`);
});

const splinter = [{ chance: 80, becomes: "spike" }];
const convertible = [
  { id: "spike", tags: ["sharp"], tier: 1, bonus: 2, max_uses: 15, only_by_name: true },
  { id: "cross", tags: ["holy"], tier: 3, max_uses: 6, usable: splinter, spent_on_use: true },
  { id: "sturdy_cross", tags: ["holy"], tier: 3, max_uses: 6, usable: splinter },
  { id: "relic", usable: { becomes: "odd_ring" }, max_uses: 3 },
  { id: "odd_ring", slot: "ring", tags: ["jewel"], effects: { random_roll_bonus: { amount: 1, stats: ["luck", "agility"] } } },
  { id: "pebble" },
];
const withConvertible = (startingItems, more = {}) => new Character(
  { ...testSettings, inventory_slots: 3, jewel_slots: { ring: 1 }, starting_items: startingItems, ...more },
  { ...catalog, items: convertible }, { gender: "other", stats, traits: ["natural_beauty", "athletic"] }, 2,
);
const idsOf = (list) => list.map(({ id }) => id);

test("using an item can turn it into another one, which takes its place", () => {
  assert.deepEqual(validateUsable(convertible, settings.stats), []);
  const rng = new Rng("cross");
  const use = (id) => {
    const character = withConvertible(["pebble", id, "pebble"]);
    const item = character.items[1];
    assert.equal(isUseful(item, character), true);
    return { character, item, ...useItem(item, character, rng) };
  };
  let turned = 0;
  for (let i = 0; i < 2000; i++) {
    const { character, newItem, isSpent, hasRoom } = use("cross");
    assert.deepEqual([isSpent, hasRoom], [true, true]);
    assert.deepEqual(idsOf(character.items), newItem ? ["pebble", "spike", "pebble"] : ["pebble", "pebble"]);
    if (!newItem) continue;
    turned++;
    assert.equal(character.items[1], newItem);
    assert.deepEqual([newItem.usesLeft, newItem.bonus, newItem.variation], [15, 2, 0]);
  }
  assert.ok(Math.abs(turned / 2000 - 0.8) < 0.04, `${turned} times a spike`);
  // Without spent_on_use, only one use is gone when it does not work.
  const tries = Array.from({ length: 50 }, () => use("sturdy_cross"));
  for (const { item, newItem, isSpent } of tries) assert.deepEqual([isSpent, item.usesLeft], newItem ? [true, 0] : [false, 5]);
  assert.equal(new Set(tries.map(({ newItem }) => newItem === null)).size, 2);
});

test("an item can turn into a jewel, with a random stat, and the player chooses if there is no room", async () => {
  const drawn = new Set();
  for (let seed = 0; seed < 30; seed++) {
    const character = withConvertible(["relic"]);
    const { newItem, hasRoom } = useItem(character.items[0], character, new Rng(seed));
    assert.deepEqual([hasRoom, character.items, character.jewels], [true, [], [newItem]]);
    drawn.add(newItem.stat);
  }
  assert.deepEqual([...drawn].sort(), ["agility", "luck"]);

  const leave = async (answer) => {
    const character = withConvertible(["relic", "odd_ring", "pebble"]);
    const [worn] = character.jewels;
    const game = gameWith(character, answering(answer));
    const { unplacedItem } = applyItem(character.items[0], game);
    const left = await leaveExtraItems(undefined, game, unplacedItem);
    assert.deepEqual([idsOf(left), idsOf(character.items), character.jewels.length], [["odd_ring"], ["pebble"], 1]);
    return character.jewels[0] === worn;
  };
  // The new one is the first of the list.
  assert.deepEqual([await leave(0), await leave(1)], [true, false]);
});

test("a found item that does not fit can turn into another one", async () => {
  const event = { id: "shrine", options: [{ id: "do_nothing", result: { gain_item: ["relic"] } }] };
  const play = async (startingItems, ...answers) => {
    const character = withConvertible(startingItems, { inventory_slots: 1 });
    const game = gameWith(character, answering(0, 0, ...answers));
    assert.equal(await playEvents(event, game), null);
    return { character, left: idsOf(game.journal.entries[0].leftItems) };
  };
  // Using the found one: the ring goes to its place.
  const worn = await play(["pebble"], 0, 0);
  assert.deepEqual([idsOf(worn.character.items), idsOf(worn.character.jewels), worn.left], [["pebble"], ["odd_ring"], []]);
  // There is a ring already, so one of them is left.
  const full = await play(["pebble", "odd_ring"], 0, 0, 1);
  assert.deepEqual([idsOf(full.character.items), full.character.jewels.length, full.left], [["pebble"], 1, ["odd_ring"]]);
  // Using the carried one makes room for the found one, and then the ring needs its own.
  const both = await play(["relic", "odd_ring"], 1, 0, 1);
  assert.deepEqual([idsOf(both.character.items), both.character.jewels.length, both.left], [["relic"], 1, ["odd_ring"]]);
});

test("an item with only_by_name is never found by its category", () => {
  const blade = { id: "blade", tags: ["sharp"], tier: 1 };
  const key = { id: "great_key", tags: ["key"], open_chance: 100, found_tier_bonus: 1, max_uses: 1 };
  const great = { id: "great_spike", tags: ["sharp"], tier: 2, only_by_name: true };
  const found = (gainItem, { list = [...convertible, blade, great, key], item = null, seed = 1 } = {}) => {
    const character = withConvertible([]);
    character.catalog = { ...catalog, items: list };
    const option = { ...(item && { roll: {} }), result: { gain_item: gainItem }, success: { gain_item: gainItem } };
    return resolveOption({ option, item }, character, rules, new Rng(seed)).foundItem?.id;
  };
  assert.deepEqual([...new Set(Array.from({ length: 50 }, (_, seed) => found([{ tag: "sharp" }], { seed })))], ["blade"]);
  assert.equal(found([{ tag: "sharp" }], { list: convertible }), undefined);
  // A key that raises the tier does not reach it either.
  assert.equal(found([{ tag: "sharp" }], { item: { ...key, usesLeft: 1 } }), "blade");
  assert.equal(found(["spike"]), "spike");
  // Once carried, it is like any other of its category.
  assert.deepEqual(idsOf(withConvertible(["spike"]).itemsWithTag("sharp")), ["spike"]);
  assert.deepEqual(validateTiers(convertible, rules), []);
  assert.equal(validateTiers([{ id: "x", only_by_name: 1 }], rules).length, 1);
});

test("the tooltip and the message of an item tell its effects", () => {
  addInterfaceTexts(read("interface.json"));
  const usable = { luck: 1, random_stats: { raise: 2, lower: 1 }, replaces_light: "torch", shows_chances: true };
  const text = usableText({ usable });
  for (const part of ["+1 suerte", "+2 a un atributo al azar", "−1 a otro atributo al azar", "cambia tu luz por", "probabilidad real"]) {
    assert.ok(text.includes(part), text);
  }
  assert.equal(usableText({ usable: { becomes: "rope" } }), "se convierte en: item.rope");
  assert.equal(usableText({ usable: { random_stats: { lower: 1 } } }), "−1 a un atributo al azar");
  const character = create();
  character.addItem("torch");
  let summary;
  const game = { ...gameWith(character, null), onItemUsed: (write) => { summary = write(); } };
  applyItem({ id: "rope", variation: 0, usable, usesLeft: 1 }, game);
  for (const part of ["pierdes: ", "ahora te ilumina: ", "ahora ves la probabilidad"]) assert.ok(summary.includes(part), summary);
  const [{ lostItem, foundItem, showsChances }] = game.journal.entries;
  assert.deepEqual([lostItem, foundItem, showsChances], [{ id: "torch", variation: 0 }, { id: "torch", variation: 0 }, true]);
});

test("the starting items exist and fit in the inventory", () => {
  const character = create(["athletic", "natural_beauty"], { starting_items: settings.starting_items });
  assert.equal(character.belongings.length, settings.starting_items.length);
});

test("every item has a known tier", () => {
  assert.deepEqual(validateTiers(catalog.items, rules), []);
  assert.equal(validateTiers([{ id: "x", tier: 99 }], rules).length, 1);
});

test("a predefined loot follows its chances, ranges and tiers", () => {
  const loot = {
    chest: [
      { chance: 70, food: [5, 15] },
      { chance: 20, gain_item: [{ tag: "tool", tiers: [2] }, { tag: "sharp", tiers: [1, 2] }] },
    ],
  };
  const items = [
    { id: "hammer", tags: ["tool"] }, { id: "crowbar", tags: ["tool"], tier: 2 },
    { id: "knife", tags: ["sharp"] }, { id: "axe", tags: ["sharp"], tier: 2 }, { id: "sword", tags: ["sharp"], tier: 3 },
  ];
  const rng = new Rng(1);
  const option = { result: { gold: 5, loot: "chest" } };
  const count = { food: 0, item: 0, nothing: 0 };
  const amounts = new Set();
  const found = new Set();
  for (let i = 0; i < 3000; i++) {
    const character = create();
    character.catalog = { ...catalog, items, loot };
    character.settings = { ...settings, inventory_slots: Infinity };
    character.food = 50;
    const { changes, foundItem } = resolveOption({ option, item: null }, character, rules, rng);
    assert.equal(changes.find(({ resource }) => resource === "gold").amount, 5);
    const food = changes.find(({ resource }) => resource === "food");
    assert.ok(!(food && foundItem));
    count[food ? "food" : foundItem ? "item" : "nothing"]++;
    if (food) amounts.add(food.amount);
    if (foundItem) found.add(foundItem.id);
  }
  assert.ok(Math.abs(count.food / 3000 - 0.7) < 0.04, `${count.food} times food`);
  assert.ok(Math.abs(count.item / 3000 - 0.2) < 0.04, `${count.item} times an item`);
  assert.deepEqual([...amounts].sort((a, b) => a - b), [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
  assert.deepEqual(found, new Set(["crowbar", "knife", "axe"]));
});

// Made up here, so changing the keys of the game does not break the tests.
const keyItems = [
  { id: "dull_key", tags: ["key"], max_uses: 1, open_chance: 75 },
  { id: "key", tags: ["key"], max_uses: 2, open_chance: 100 },
  { id: "great_key", tags: ["key"], max_uses: 1, open_chance: 100, found_tier_bonus: 1 },
  ...[1, 2, 4].map((tier) => ({ id: `sword_${tier}`, tags: ["sharp"], tier })),
];
const withKeys = (id) => {
  const character = create(undefined, { starting_items: [], inventory_slots: 50 });
  character.catalog = { ...catalog, items: keyItems };
  character.addItem(id);
  return character;
};
const keyOption = { id: "use_key", requires: { tag: "key" }, roll: {}, ...written() };
const keyEvent = (option = keyOption) => ({
  id: "chest", place: "room", min_floor: 1, options: [{ id: "do_nothing", result: {} }, option],
});

test("a key opens by its own chance, whatever the stats and the floor, and each attempt uses it up", () => {
  const offer = (id, floor = 1) => offerOptions(keyEvent(), floor, withKeys(id), rules)[1];
  assert.deepEqual([offer("dull_key").uses[0].risk, offer("dull_key", 10).uses[0].risk, offer("key", 10).uses[0].risk],
    ["favorable", "favorable", "confident"]);
  assert.equal(offerOptions(keyEvent(), 1, create(), rules).length, 1);
  const rng = new Rng(1);
  const tryKey = (id) => {
    const character = withKeys(id);
    const { outcome } = resolveOption(choose(offerOptions(keyEvent(), 10, character, rules)[1]), character, rules, rng);
    return { outcome, uses: character.items[0]?.usesLeft ?? 0 };
  };
  const dull = Array.from({ length: 3000 }, () => tryKey("dull_key"));
  const opened = dull.filter(({ outcome }) => outcome === "success").length / 3000;
  assert.ok(Math.abs(opened - 0.75) < 0.03, `${opened}`);
  assert.ok(dull.every(({ uses }) => uses === 0));
  assert.ok(Array.from({ length: 300 }, () => tryKey("key")).every(({ outcome, uses }) => outcome === "success" && uses === 1));
  // It is the same in the option of an attribute, which has a stat and a difficulty.
  const attribute = { id: "pick", attribute_option: true, roll: { stat: "luck", difficulty: 99 }, ...written(), with_item: [{ id: "k", tag: "key", ...written() }] };
  assert.equal(offerOptions(keyEvent(attribute), 1, withKeys("key"), rules)[1].uses[0].risk, "confident");
});

test("the best keys raise the tier of what is found in a category, if they open", () => {
  const found = (id, gainItem, outcome = "success") => {
    const option = { ...keyOption, success: { gain_item: gainItem }, failure: { gain_item: gainItem } };
    const character = withKeys(id);
    return resolveOption({ option, item: character.items[0] }, character, rules, new Rng(1), null, () => outcome === "success")
      .foundItem.id;
  };
  const tier = (number) => [{ tag: "sharp", tiers: [number] }];
  assert.equal(found("key", tier(1)), "sword_1");
  assert.equal(found("great_key", tier(1)), "sword_2");
  assert.equal(found("great_key", tier(1), "failure"), "sword_1");
  // There is none of tier 3, and nothing is over tier 4.
  assert.deepEqual([found("great_key", tier(2)), found("great_key", tier(4))], ["sword_2", "sword_4"]);
  assert.equal(found("great_key", ["sword_1"]), "sword_1");
});

test("mistakes in the keys and in the options that use them are reported", () => {
  assert.deepEqual(validateKeys(items), []);
  const problems = (key) => validateKeys([{ id: "x", ...key }]).length;
  assert.deepEqual([{ open_chance: 0 }, { open_chance: 101 }, { open_chance: "75" }, { found_tier_bonus: 0.5 }, { open_chance: 0.5 }]
    .map(problems), [1, 1, 1, 1, 0]);
  const withItems = (all, option) => validateEvent(keyEvent(option), settings.stats, { ...catalog, items: all });
  assert.deepEqual(withItems(keyItems), []);
  // An item without its own chance rolls a stat, so the option has to tell which one.
  const plain = [...keyItems, { id: "toy_key", tags: ["key"] }];
  assert.equal(withItems(plain).length, 2);
  assert.deepEqual(withItems(plain, { ...keyOption, roll: { stat: "luck", difficulty: 5 } }), []);
});

test("items that take light away never leave less than none", () => {
  const character = create();
  character.catalog = { ...catalog, items: [{ id: "gloom", effects: { light_radius: -9 } }] };
  character.addItem("gloom");
  assert.equal(character.lightRadius, 0);
});

test("found items may be better or worse, if they add a bonus", () => {
  const items = [{ id: "knife", tags: ["any"], bonus: 3 }, { id: "ring", tags: ["any"] }];
  const custom = {
    ...rules, item_variations: [{ bonus: -1, weight: 10 }, { bonus: 0, weight: 80 }, { bonus: 1, weight: 10 }],
  };
  const option = { result: { gain_item: { tag: "any" } } };
  const rng = new Rng(1);
  const count = {};
  for (let i = 0; i < 4000; i++) {
    const character = create();
    character.catalog = { ...catalog, items };
    const { foundItem: { id, variation } } =
      resolveOption({ option, item: null }, character, custom, rng);
    const carried = character.items.at(-1);
    assert.equal(carried.variation, variation);
    assert.equal(carried.bonus, id === "knife" ? 3 + variation : undefined);
    count[`${id} ${variation}`] = (count[`${id} ${variation}`] ?? 0) + 1;
  }
  assert.deepEqual(Object.keys(count).sort(), ["knife -1", "knife 0", "knife 1", "ring 0"]);
  assert.ok(count["knife 1"] > 140 && count["knife 1"] < 260, `${count["knife 1"]} better knives`);
});

test("mistakes in a predefined loot are reported", () => {
  assert.deepEqual(validateLoot(catalog.loot, settings.stats, catalog.items), []);
  const problems = (results) => validateLoot({ x: results }, settings.stats, catalog.items).length;
  assert.equal(problems([{ chance: 70, food: 5 }, { chance: 40, gold: 5 }]), 1);
  assert.equal(problems([{ chance: 10, food: [15, 5] }]), 1);
  assert.equal(problems([{ chance: 10, foood: 5 }]), 1);
  assert.equal(problems([{ food: 5 }]), 1);
  assert.equal(problems([{ chance: 10, gain_item: [{ tag: "sharp", tiers: [99] }] }]), 0);
  assert.equal(problems([{ chance: 10, gain_item: [{ tiers: [1] }] }]), 1);
  assert.equal(problems([{ chance: 10, gain_item: ["nope"] }]), 1);
  assert.equal(problems([{ chance: 10, gain_item: [{ tag: "sharp", tier: 1 }] }]), 1);
  assert.equal(problems([{ chance: 10, gain_item: [{ tag: "sharp", tiers: 1 }] }]), 1);
  const event = {
    place: "room", min_floor: 1,
    options: [{ id: "do_nothing", result: {} }, { id: "open", result: { loot: "nope" } }],
  };
  assert.equal(validateEvent(event, settings.stats, catalog).length, 1);
});

test("a category without items is skipped, but an unknown item is reported", () => {
  const event = {
    place: "room", min_floor: 1, options: [
      { id: "do_nothing", result: {} }, { id: "open", result: { gain_item: [{ tag: "nope" }, "nope"] } },
    ],
  };
  assert.deepEqual(validateEvent(event, settings.stats, catalog), ["open: unknown item nope"]);

  const found = (gainItem) => {
    const rng = new Rng(1);
    const option = { result: { gain_item: gainItem } };
    return Array.from({ length: 50 }, () => resolveOption({ option, item: null }, create(), rules, rng));
  };
  const missing = [{ tag: "nope" }, { tag: "sharp", tiers: [99] }];
  assert.ok(found([...missing, "torch"]).every(({ foundItem }) => foundItem.id === "torch"));
  assert.ok(found(missing).every(({ foundItem, hasRoom }) => foundItem === null && hasRoom));
});

test("a carried torch widens the light, and lost light can be recovered", () => {
  const character = create();
  character.addItem("torch");
  assert.equal(character.lightRadius, 3);
  assert.equal(character.change("light", -1), -1);
  assert.equal(character.lightRadius, 2);
  assert.equal(character.change("light", 5), 1);
});

test("the light never goes over its limit, and what is over it counts again if some is lost", () => {
  const sun = { id: "sun", effects: { light_radius: 4 } };
  const character = create(["adapted_eyes", "tidy"], { max_light_radius: 6 });
  character.catalog = { ...catalog, items: [...items, sun] };
  const torch = character.makeItem("torch");
  character.placeItem(torch);
  assert.equal(character.lightRadius, 4);
  character.addItem("sun");
  assert.deepEqual([character.lightRadius, character.unlimitedLightRadius], [6, 8]);
  character.removeItem(torch);
  assert.equal(character.lightRadius, 6);
  character.change("light", -2);
  assert.equal(character.lightRadius, 5);
  // Not even something that assures a minimum goes over it.
  character.traits.push({ id: "owl", effects: { min_light_radius: 9 } });
  assert.equal(character.lightRadius, 6);
  assert.equal(create([], { max_light_radius: undefined, traits_to_choose: 0 }).maxLightRadius, Infinity);
  assert.ok(Number.isInteger(settings.max_light_radius) && settings.max_light_radius > 0);
});

test("the parts of a total add up to it", () => {
  const ring = { id: "ring", slot: "ring", effects: { roll_bonus: { strength: -1 }, light_radius: 1 } };
  const character = create(["muscular", "adapted_eyes"]);
  character.catalog = { ...catalog, items: [...items, ring] };
  character.addItem("ring");
  const parts = character.contributions((effects) => effects.roll_bonus?.strength);
  assert.deepEqual(parts.map(({ source }) => source.id), ["muscular", "ring"]);
  const sum = (list, base) => list.reduce((total, { amount }) => total + amount, base);
  assert.equal(sum(parts, stats.strength), character.rollBonus("strength"));
  assert.equal(
    sum(character.contributions((effects) => effects.light_radius), character.light), character.lightRadius,
  );
});

test("the light source has a place of its own, for a single one", () => {
  const lantern = { id: "lantern", slot: "light", tags: ["fire"], effects: { light_radius: 2 } };
  const character = create();
  character.catalog = { ...catalog, items: [...items, lantern] };
  while (character.addItem("rope"));
  // It fits even with the inventory full, and takes up none of it.
  assert.equal(character.addItem("torch"), true);
  const torch = character.lightSource;
  assert.deepEqual([torch.id, character.items.length, character.lightRadius], ["torch", 5, 3]);
  // Another one has to replace it.
  const found = resolveOption({ option: { result: { gain_item: ["lantern"] } }, item: null }, character, rules, new Rng(1));
  assert.deepEqual([found.hasRoom, character.lightSource], [false, torch]);
  assert.deepEqual(character.rivalsOf("lantern"), [torch]);
  character.removeItem(torch);
  assert.deepEqual([character.lightSource, character.lightRadius], [null, 2]);
  assert.equal(character.addItem("lantern"), true);
  assert.equal(character.lightRadius, 4);
  assert.ok(character.belongings.includes(character.lightSource));
});

test("events can use the light source and wear it out, but do not pick it by chance", () => {
  const event = {
    id: "webs", place: "room", min_floor: 1, options: [
      { id: "do_nothing", result: {} },
      { id: "luck", attribute_option: true, roll: { stat: "luck", difficulty: 5 }, ...written(), with_item: [{ id: "burn", tag: "fire", ...written() }] },
      { id: "light_up", requires: { tag: "fire" }, result: {} },
    ],
  };
  assert.deepEqual(validateEvent(event, settings.stats, catalog), []);
  const character = create(undefined, { starting_items: ["torch"] });
  const torch = character.lightSource;
  const offers = offerOptions(event, 1, character, rules);
  assert.deepEqual(offers.map(({ option }) => option.id), ["do_nothing", "burn", "light_up"]);
  torch.usesLeft = 1;
  assert.equal(resolveOption(choose(offers[1]), character, rules, fixedRng(5)).lostItem, torch);
  assert.deepEqual([character.lightSource, character.lightRadius], [null, 2]);
  character.addItem("torch");
  assert.deepEqual(["any", "fire"].map((tag) => canHappen({ picks_item: tag }, character)), [false, true]);
});

// Backpacks made up here, with five things for the inventory.
const packs = [
  { id: "satchel", slot: "backpack", tags: ["wearable"], effects: { inventory_slots: 1, roll_bonus: { charisma: 1 } } },
  { id: "big_pack", slot: "backpack", tags: ["wearable"], effects: { inventory_slots: 3, roll_bonus: { agility: -1 } } },
  { id: "pebble", tags: ["stone"] },
  { id: "snack", usable: { strength: 1 } },
];
const withPacks = (startingItems) => new Character(
  { ...testSettings, inventory_slots: 2, starting_items: startingItems }, { ...catalog, items: [...packs, ...items] },
  { gender: "other", stats, traits: ["natural_beauty", "athletic"] }, 2,
);
// Answers each question with the choice whose label starts with the next answer.
const answering = (...answers) => {
  const asked = [];
  return {
    asked,
    ask: async (shown) => {
      asked.push(shown);
      const choice = answers.shift();
      const index = typeof choice === "number" ? choice : shown.choices.findIndex(({ label }) => label.includes(choice));
      assert.ok(shown.choices[index], `no choice ${choice}`);
      return index;
    },
  };
};
const gameWith = (character, scene) => ({
  scene, character, data: { rules, events: [] }, rng: new Rng(1), floorNumber: 1, showsRisk: false,
  journal: new Journal(10), onChange() {}, onItemUsed() {}, onEventStarted() {}, onEventRemoved() {},
});

test("the backpack has a place of its own, for a single one, and its effects count", () => {
  const character = withPacks(["pebble", "pebble", "pebble", "satchel"]);
  // It makes room for the rest whatever its place in the list, and takes up none.
  assert.deepEqual([character.backpack.id, character.items.length, character.inventorySlots], ["satchel", 3, 3]);
  assert.equal(character.rollBonus("charisma"), withPacks([]).rollBonus("charisma") + 1);
  assert.equal(character.addItem("big_pack"), false);
  assert.deepEqual(character.rivalsOf("big_pack"), [character.backpack]);
  assert.equal(character.extraItemsAfterSwap(character.backpack, character.makeItem("big_pack")), 0);
  assert.ok(character.belongings.includes(character.backpack));
  assert.deepEqual(["any", "wearable"].map((tag) => canHappen({ picks_item: tag }, withPacks(["satchel"]))), [false, true]);
  // Without it, nothing is lost by itself.
  character.removeItem(character.backpack);
  assert.deepEqual([character.backpack, character.items.length, character.extraItems], [null, 3, 1]);
  assert.equal(character.addItem("pebble"), false);
});

test("the player chooses what to leave when the items no longer fit", async () => {
  const character = withPacks(["big_pack", "pebble", "snack", "pebble", "rope"]);
  character.removeItem(character.backpack);
  // Using something also makes room.
  const scene = answering("snack", 0, "rope");
  const left = await leaveExtraItems("x", gameWith(character, scene));
  assert.deepEqual(left.map(({ id }) => id), ["rope"]);
  assert.deepEqual([character.items.map(({ id }) => id), character.extraItems], [["pebble", "pebble"], 0]);
  assert.equal(scene.asked.length, 3);
});

test("changing to a smaller backpack warns first, and everything left is in the story", async () => {
  const event = { id: "shop", options: [{ id: "do_nothing", result: { gain_item: ["satchel"] } }] };
  const play = async (...answers) => {
    const character = withPacks(["big_pack", "pebble", "pebble", "pebble", "rope", "rope"]);
    const scene = answering(0, 0, ...answers);
    const game = gameWith(character, scene);
    assert.equal(await playEvents(event, game), null);
    return { character, scene, left: game.journal.entries[0].leftItems.map(({ id }) => id) };
  };
  const changed = await play("big_pack", "rope", "rope");
  assert.deepEqual(changed.left, ["big_pack", "rope", "rope"]);
  assert.deepEqual([changed.character.backpack.id, changed.character.items.length], ["satchel", 3]);
  const hints = changed.scene.asked[2].choices.map(({ hint }) => hint);
  assert.ok(hints[1].length > 0 && !hints[0].includes(hints[1]));
  const kept = await play("satchel");
  assert.deepEqual([kept.left, kept.character.backpack.id, kept.character.items.length], [["satchel"], "big_pack", 5]);
});

test("losing the backpack in an event asks what to leave before it ends", async () => {
  const event = {
    id: "thief", picks_item: "wearable", options: [{ id: "do_nothing", result: { lose_item_chance: 1 } }],
  };
  const character = withPacks(["satchel", "pebble", "pebble", "rope"]);
  const game = gameWith(character, answering(0, 0, "rope"));
  await playEvents(event, game);
  assert.deepEqual([character.backpack, character.items.map(({ id }) => id)], [null, ["pebble", "pebble"]]);
  assert.deepEqual(game.journal.entries[0].leftItems.map(({ id }) => id), ["rope"]);
});

test("an option for any item lets the player choose one of everything that is carried", async () => {
  const event = {
    id: "recycling", place: "room", min_floor: 1, options: [
      { id: "do_nothing", result: {} },
      { id: "give", requires: { tag: "any" }, result: { food: 50, lose_item_chance: 1 } },
    ],
  };
  assert.deepEqual(validateEvent(event, settings.stats, catalog), []);
  // Of each place, the one that is given is gone and the rest stay.
  const carried = ["satchel", "pebble", "rope"];
  const ring = { id: "ring", slot: "ring" };
  const make = (ids) => {
    const character = withPacks(ids);
    character.catalog = { ...character.catalog, items: [...character.catalog.items, ring] };
    character.addItem("ring");
    character.food = 100;
    return character;
  };
  for (const id of [...carried, "ring"]) {
    const character = make(carried);
    const ids = () => character.belongings.map((item) => item.id);
    const before = ids();
    const game = gameWith(character, answering(1, before.indexOf(id), 0));
    await playEvents(event, game);
    assert.deepEqual(ids(), before.filter((other) => other !== id));
    assert.equal(character.food, 150);
    assert.equal(game.journal.entries[0].lostItem.id, id);
  }
  // With a single item it also asks, and the player can go back and give nothing.
  const character = make([]);
  await playEvents(event, gameWith(character, answering(1, 1, 0, 0)));
  assert.deepEqual([character.belongings.length, character.food], [1, 100]);
  character.removeItem(character.jewels[0]);
  assert.deepEqual(offerOptions(event, 1, character, rules).map(({ option }) => option.id), ["do_nothing"]);
});

test("the fog keeps its dark edge when the light changes", () => {
  const exploration = new Exploration({ start: { x: 0, y: 0 } }, { darkness_by_distance: [0, 0, 0.75] });
  const seen = (radius) => {
    exploration.lightRadius = radius;
    return [0, 1, 2, 3, 4].map((x) => exploration.darknessAt(x, 0));
  };
  assert.deepEqual(seen(0), [0, 1, 1, 1, 1]);
  assert.deepEqual(seen(1), [0, 0.75, 1, 1, 1]);
  assert.deepEqual(seen(2), [0, 0, 0.75, 1, 1]);
  assert.deepEqual(seen(3), [0, 0, 0, 0.75, 1]);
});

test("every image of the map, the events and the items has its file", () => {
  const paths = pathsByName(read("images/index.json"));
  const named = [
    ...[...events, ...catalog.items].map(({ sprite }) => sprite),
    ...events.map(({ icon }) => icon).filter((icon) => icon !== NO_ICON),
    ...tileImages(read("settings/floor_tiles.json")),
  ].filter(Boolean);
  for (const name of new Set([...GAME_SPRITES, `${CHARACTER}-left`, ...named])) {
    assert.ok(paths.has(name), `${name}.png is missing, or run content/images/_build_index.py`);
  }
});

test("the index of images lists every file, and no two have the same name", () => {
  const listed = read("images/index.json");
  const files = readdirSync(new URL("../content/images/", import.meta.url), { recursive: true })
    .map((path) => path.replaceAll("\\", "/"))
    .filter((path) => /\.png$/i.test(path) && !/(^|\/)_/.test(path));
  assert.deepEqual([...listed].sort(), files.sort(), "run content/images/_build_index.py");
  const names = listed.map((path) => path.split("/").at(-1));
  const misplaced = listed.filter((path) => !/^(icons|map_icons|landscapes|tiles|playable_characters)\//.test(path));
  assert.deepEqual(misplaced, [], "images go in icons/, map_icons/, landscapes/, tiles/ or playable_characters/");
  assert.deepEqual(names.filter((name, i) => names.indexOf(name) !== i), [], "repeated names");
});

test("the indexes list every file, and each id is the name of its file", () => {
  // Files whose name starts with "_" are drafts, which the game does not use.
  const check = (folder, ids) => {
    const url = new URL(`../content/${folder}/`, import.meta.url);
    // The folder of a place without events may not exist.
    const files = (existsSync(url) ? readdirSync(url) : [])
      .filter((name) => /^[^_].*\.json$/.test(name) && name !== "index.json");
    assert.deepEqual(ids.map((id) => `${id}.json`).sort(), files.sort(), `${folder}: run _build_index.py`);
    for (const id of ids) assert.equal(read(`${folder}/${id}.json`).id, id, `${folder}/${id}.json`);
  };
  check("items", read("items/index.json"));
  for (const [place, ids] of Object.entries(read("events/index.json"))) check(`events/${place}`, ids);
});

test("event files are valid", () => {
  for (const event of events) assert.deepEqual(validateEvent(event, settings.stats, catalog), [], event.id);
  assert.deepEqual(validateChains(events), []);
});

test("every text is written", () => {
  // The editor only writes the events and the items in Spanish, which is shown until they are translated.
  const everyLanguage = Object.keys(LANGUAGES);
  const onlySpanish = ["es"];
  // A text of an event can also be a list of variants.
  const check = (text, where, languages) => {
    if (!Array.isArray(text)) return checkOne(text, where, languages);
    assert.ok(text.length > 0, `${where}: empty list of texts`);
    text.forEach((variant, index) => checkOne(variant, `${where}, text ${index + 1}`, languages));
  };
  const checkOne = (translations, where, languages) => {
    for (const language of languages) {
      assert.ok(translations?.[language]?.trim(), `${where}: missing text in "${language}"`);
    }
  };
  for (const [key, text] of Object.entries(read("interface.json"))) check(text, key, everyLanguage);
  for (const { id, name, description, usable = [] } of catalog.items) {
    check(name, id, onlySpanish);
    if (description) check(description, `${id}, description`, onlySpanish);
    for (const { text } of [usable].flat()) if (text) check(text, `${id}, usable`, onlySpanish);
  }
  for (const { id, name, description } of catalog.traits) {
    check(name, id, everyLanguage);
    check(description, id, everyLanguage);
  }
  for (const event of events) {
    check(event.text, event.id, onlySpanish);
    // The attribute options that are not written yet are told apart, below.
    for (const option of playableOptions(event)) {
      check(option.label, `${event.id}, ${option.id}`, onlySpanish);
      for (const outcome of option.roll ? ["success", "failure"] : ["result"]) {
        check(option[outcome].text, `${event.id}, ${option.id}, ${outcome}`, onlySpanish);
      }
    }
  }
});

test("what is left to write in the attribute options, which is not a mistake", (context) => {
  for (const event of events) {
    const playable = new Set(playableOptions(event).map(({ id }) => id));
    const left = settings.stats.filter((stat) => !event.options.some((option) =>
      option.attribute_option && option.roll.stat === stat && playable.has(option.id)));
    if (left.length > 0) context.diagnostic(`${event.id}: ${left.join(", ")}`);
  }
});
