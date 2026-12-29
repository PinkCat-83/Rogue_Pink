import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { Character, GENDERS, isValidCreation, randomCreation } from "../js/core/character.js";
import {
  canHappen, drawOrder, isActive, NO_ICON, offerOptions, pickEvent, pickEventItem, resolveOption, returnEvent,
  shuffleOffers, successChance, validateEvent, validateLoot, validateTiers,
} from "../js/core/events.js";
import { Exploration } from "../js/core/exploration.js";
import { isUseful, useItem, validateUsable } from "../js/core/item-use.js";
import { Rng } from "../js/core/rng.js";
import { addInterfaceTexts, LANGUAGES } from "../js/ui/i18n.js";
import { effectLines } from "../js/ui/item-texts.js";
import { GAME_SPRITES, pathsByName } from "../js/ui/sprites.js";

const read = (path) => JSON.parse(readFileSync(new URL(`../content/${path}`, import.meta.url)));
const settings = read("settings/character.json");
const rules = read("settings/rules.json");
const items = read("items/index.json").map((id) => read(`items/${id}.json`));
const catalog = { traits: read("traits.json"), items, loot: read("loot.json") };
const events = Object.entries(read("events/index.json")).flatMap(([place, ids]) =>
  ids.map((id) => ({ ...read(`events/${place}/${id}.json`), place })));
const zombie = events.find((event) => event.id === "zombie_attack");
const optionOf = (id) => zombie.options.find((option) => option.id === id);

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
    const [{ option, risk }] = offerOptions(event, 1, character, rules, new Rng(1));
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
    offerOptions(zombie, 1, character, rules, new Rng(1)).map(({ option }) => option.id);
  assert.deepEqual(ids(create()), ["do_nothing", "use_fists", "use_holy", "use_blade"]);
  assert.deepEqual(ids(create(undefined, { starting_items: [] })), ["do_nothing", "use_fists"]);
});

test("outcomes change the character and may cost the item", () => {
  const character = create();
  const choose = (id, rng) => resolveOption(
    offerOptions(zombie, 1, character, rules, rng).find(({ option }) => option.id === id),
    character, rules, rng,
  );
  assert.equal(choose("do_nothing", fixedRng(1)).outcome, "result");
  assert.deepEqual([character.health, character.sanity], [120, 4]);
  assert.equal(choose("use_blade", fixedRng(10)).outcome, "success");
  assert.deepEqual([character.gold, character.items.length], [5, 2]);
  assert.equal(choose("use_blade", fixedRng(1, true)).lostItem.id, "rusty_knife");
  assert.equal(character.items.length, 1);
});

test("an item disappears after its last use, even if the event keeps it", () => {
  const character = create();
  const option = { id: "x", roll: { stat: "luck", difficulty: 1 }, success: {}, failure: {} };
  const [knife] = character.itemsWithTag("sharp");
  for (let i = 0; i < 9; i++) {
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
  const all = ["corridor", "room", "both", "floor_change"].map((place) => ({ id: place, place, min_floor: 1 }));
  const found = (place) => {
    const timesSeen = new Map();
    const rng = new Rng(1);
    return new Set(Array.from({ length: 20 }, () => pickEvent(all, place, 1, timesSeen, rng).id));
  };
  assert.deepEqual(found("corridor"), new Set(["corridor", "both"]));
  assert.deepEqual(found("room"), new Set(["room", "both"]));
  assert.deepEqual(found("floor_change"), new Set(["floor_change"]));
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

// An event with an attribute option for each of these stats and these specific options.
const drawnEvent = (statsOn, specific, more = {}) => ({
  id: "test", place: "room", min_floor: 1, ...more, options: [
    { id: "do_nothing", result: {} },
    ...Object.keys(stats).map((stat) => ({
      id: stat, attribute_option: true, ...(!statsOn.includes(stat) && { active: false }),
      roll: { stat, difficulty: 6 }, success: {}, failure: {},
    })),
    ...specific.map(([id, requires]) => ({ id, ...(requires && { requires }), result: {} })),
  ],
});
// The ids that are offered with each seed.
const draws = (event, character, count = 500) => Array.from({ length: count }, (_, seed) => {
  const rng = new Rng(seed);
  return offerOptions(drawOrder(event, rng), 1, character, rules, rng).map(({ option }) => option.id);
});
const allStats = Object.keys(stats);

test("an event with attribute options offers doing nothing, 2 of them and 2 specific ones", () => {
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
  // The ones that are turned off never come out, and the rest are equally likely.
  assert.deepEqual(Object.keys(count).sort(),
    ["a", "agility", "b", "c", "d", "do_nothing", "e", "f", "luck", "strength"]);
  for (const id of ["strength", "agility", "luck"]) assert.ok(Math.abs(count[id] / 3000 - 2 / 3) < 0.04, id);
  for (const id of ["a", "b", "c", "d", "e", "f"]) assert.ok(Math.abs(count[id] / 3000 - 1 / 3) < 0.04, id);
});

test("an event with few options offers the ones there are", () => {
  for (const ids of draws(drawnEvent(["luck"], [["a"]]), create(), 20)) {
    assert.deepEqual([...ids].sort(), ["a", "do_nothing", "luck"]);
  }
  // Without attribute options that are turned on, nothing is drawn.
  const specific = ["a", "b", "c", "d", "e"].map((id) => [id]);
  for (const ids of draws(drawnEvent([], specific), create(), 20)) assert.equal(ids.length, 6);
});

test("an option whose item is carried always comes out, and what cannot be chosen never does", () => {
  // The character carries something sharp and something holy, and no gold.
  const event = drawnEvent(allStats, [
    ["a"], ["b"], ["c"], ["blade", { tag: "sharp" }], ["climb", { tag: "rope" }], ["pay", { gold: 5 }],
  ]);
  const character = create();
  const seen = new Set();
  for (const ids of draws(event, character)) {
    assert.ok(ids.includes("blade") && ids.length === 5);
    ids.forEach((id) => seen.add(id));
  }
  assert.ok(!seen.has("climb") && !seen.has("pay") && ["a", "b", "c"].every((id) => seen.has(id)));
  // Having the gold only lets the option into the draw.
  character.gold = 5;
  const paid = draws(event, character).filter((ids) => ids.includes("pay")).length;
  assert.ok(paid > 75 && paid < 175, `${paid} times`);
});

test("with items for more than 2 options, 2 of them are drawn", () => {
  const event = drawnEvent(["luck"], [
    ["a"], ["blade", { tag: "sharp" }], ["pray", { tag: "holy" }], ["burn", { tag: "fire" }],
  ]);
  const character = create();
  character.addItem("torch");
  const seen = new Set();
  for (const ids of draws(event, character)) {
    assert.equal(ids.length, 4);
    assert.ok(!ids.includes("a"));
    ids.forEach((id) => seen.add(id));
  }
  assert.deepEqual([...seen].sort(), ["blade", "burn", "do_nothing", "luck", "pray"]);
});

test("a persistent event offers the same options on every visit, unless what is carried changes", () => {
  const event = drawnEvent(allStats, [["a"], ["b"], ["c"], ["climb", { tag: "rope" }]], { persistent_event: true });
  for (let seed = 0; seed < 50; seed++) {
    const rng = new Rng(seed);
    const character = create();
    const drawn = drawOrder(event, rng);
    const visit = () => offerOptions(drawn, 1, character, rules, rng).map(({ option }) => option.id).sort();
    const first = visit();
    for (let i = 0; i < 5; i++) assert.deepEqual(visit(), first);
    character.addItem("rope");
    const withRope = visit();
    assert.ok(withRope.includes("climb"));
    assert.deepEqual(withRope.filter((id) => allStats.includes(id)), first.filter((id) => allStats.includes(id)));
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
  assert.equal(problems(nothing, [], many), 1);
  assert.equal(problems(({ luck }) => { luck.roll.stat = "strength"; }), 1);
  assert.equal(problems(({ luck }) => { luck.requires = { gold: 5 }; }), 1);
  assert.equal(problems(({ luck }) => { delete luck.roll; luck.result = {}; }), 1);
  assert.equal(problems(({ luck }) => { luck.active = "yes"; }), 1);
  assert.equal(problems(({ a }) => { a.active = false; }, ["luck"], [["a"], ["b"]]), 1);
  // One that is turned off may be half written.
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
      { id: "trade", result: { lose_item_chance: 1, gain_item: ["torch", { tag: "rope" }, { tag: "sharp" }] } },
      { id: "steal", roll: { stat: "luck", difficulty: 5 }, success: {}, failure: {} },
    ],
  };
  assert.deepEqual(validateEvent(event, settings.stats, catalog), []);
  const found = new Set();
  for (let seed = 0; seed < 100; seed++) {
    const character = create();
    character.addItem("torch");
    const torch = character.items.at(-1);
    const uses = torch.usesLeft;
    const [nothing, trade, steal] = offerOptions(event, 1, character, rules, new Rng(seed));
    // Neither helps with the roll nor wears out.
    assert.equal(steal.item, null);
    resolveOption(steal, character, rules, new Rng(seed), torch);
    resolveOption(nothing, character, rules, new Rng(seed), torch);
    assert.equal(torch.usesLeft, uses);
    const { lostItem, foundItem } = resolveOption(trade, character, rules, new Rng(seed), torch);
    assert.equal(lostItem, torch);
    assert.ok(!character.items.includes(torch));
    found.add(foundItem.id);
  }
  assert.ok(!found.has("torch") && found.has("rope") && found.has("rusty_knife"), [...found].join());
});

test("mistakes in the item of an event are reported", () => {
  const problems = (more) => validateEvent({ ...zombie, ...more }, settings.stats, catalog).length;
  const options = zombie.options.filter(({ requires }) => !requires?.tag);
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
    offerOptions(event, floor, create(), rules, new Rng(1))[0].option.roll.difficulty;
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
  const fightOn = (floor) => offerOptions(event, floor, character, rules, new Rng(1))[1];
  assert.deepEqual(
    [4, 5, 6, 7, 10].map((floor) => fightOn(floor).option.roll.difficulty), [6, 7, 7, 8, 9],
  );
  // What the player is told counts the extra difficulty, and so does the roll.
  assert.notEqual(fightOn(4).risk, fightOn(10).risk);
  const face = 6 - character.rollBonus("strength");
  const outcomeOn = (floor) =>
    resolveOption(fightOn(floor), character, rules, fixedRng(face)).outcome;
  assert.deepEqual([outcomeOn(4), outcomeOn(5)], ["success", "failure"]);
  assert.equal(event.options[1].roll.difficulty, 6);
});

test("options that cost gold are hidden without it", () => {
  const event = { options: [{ id: "buy", requires: { gold: 5 }, result: { gold: -5 } }] };
  const character = create();
  assert.equal(offerOptions(event, 1, character, rules, new Rng(1)).length, 0);
  character.change("gold", 5);
  assert.equal(offerOptions(event, 1, character, rules, new Rng(1)).length, 1);
});

test("found items are taken only if they fit", () => {
  const find = (character, id) =>
    resolveOption({ option: { result: { gain_item: [id] } }, item: null }, character, rules, new Rng(1));
  const character = create();
  for (let i = 0; i < 3; i++) assert.equal(find(character, "rope").hasRoom, true);
  assert.deepEqual([find(character, "torch").hasRoom, character.items.length], [false, 5]);
  assert.equal(character.rivalsOf("torch").length, 5);
  // Used up to make room for a new item, which keeps the uses that it has left.
  const found = character.makeItem("torch");
  found.usesLeft = 1;
  assert.equal(character.placeItem(found), false);
  character.removeItem(character.items[0]);
  assert.equal(character.placeItem(found), true);
  assert.equal(character.items.at(-1).usesLeft, 1);
  assert.equal(find(character, "copper_ring").hasRoom, true);
  assert.equal(character.rollBonus("luck"), stats.luck + 1);
  character.removeItem(character.jewels[0]);
  assert.equal(character.rollBonus("luck"), stats.luck);
});

test("a category gives any of its items, and can be mixed with single items", () => {
  const sharp = catalog.items.filter(({ tags }) => tags?.includes("sharp")).map(({ id }) => id);
  const found = (gainItem) => {
    const rng = new Rng(1);
    const option = { result: { gain_item: gainItem } };
    return Array.from({ length: 300 }, () =>
      resolveOption({ option, item: null }, create(), rules, rng).foundItem.id);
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
    { chance: 5, health: 5 }, [{ health: 5 }], [{ chance: 60, luck: 1 }, { chance: 60, luck: 1 }], [{ chance: 5, luk: 1 }]]) {
    assert.equal(validateUsable([{ id: "x", usable }], settings.stats).length, 1, JSON.stringify(usable));
  }
});

test("the starting items exist and fit in the inventory", () => {
  const character = create(["athletic", "natural_beauty"], { starting_items: settings.starting_items });
  assert.equal(character.items.length + character.jewels.length, settings.starting_items.length);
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
  assert.equal(problems([{ chance: 10, gain_item: [{ tag: "sharp", tiers: [99] }] }]), 1);
  assert.equal(problems([{ chance: 10, gain_item: [{ tag: "sharp", tier: 1 }] }]), 1);
  assert.equal(problems([{ chance: 10, gain_item: [{ tag: "sharp", tiers: 1 }] }]), 1);
  const event = {
    place: "room", min_floor: 1,
    options: [{ id: "do_nothing", result: {} }, { id: "open", result: { loot: "nope" } }],
  };
  assert.equal(validateEvent(event, settings.stats, catalog).length, 1);
});

test("a category without items is reported", () => {
  const event = {
    place: "room", min_floor: 1, options: [
      { id: "do_nothing", result: {} }, { id: "open", result: { gain_item: [{ tag: "nope" }, "nope"] } },
    ],
  };
  assert.equal(validateEvent(event, settings.stats, catalog).length, 2);
});

test("a carried torch widens the light, and lost light can be recovered", () => {
  const character = create();
  character.addItem("torch");
  assert.equal(character.lightRadius, 3);
  assert.equal(character.change("light", -1), -1);
  assert.equal(character.lightRadius, 2);
  assert.equal(character.change("light", 5), 1);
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

test("every image of the map, the events and the items has its file, in any folder", () => {
  const paths = pathsByName(read("images/index.json"));
  const named = [
    ...[...events, ...catalog.items].map(({ sprite }) => sprite),
    ...events.map(({ icon }) => icon).filter((icon) => icon !== NO_ICON),
  ].filter(Boolean);
  for (const name of new Set([...GAME_SPRITES, ...named])) {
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
  assert.deepEqual(names.filter((name, i) => names.indexOf(name) !== i), [], "repeated names");
});

test("the indexes list every file, and each id is the name of its file", () => {
  // Files whose name starts with "_" are drafts, which the game does not use.
  const check = (folder, ids) => {
    const files = readdirSync(new URL(`../content/${folder}/`, import.meta.url))
      .filter((name) => /^[^_].*\.json$/.test(name) && name !== "index.json");
    assert.deepEqual(ids.map((id) => `${id}.json`).sort(), files.sort(), `${folder}: run _build_index.py`);
    for (const id of ids) assert.equal(read(`${folder}/${id}.json`).id, id, `${folder}/${id}.json`);
  };
  check("items", read("items/index.json"));
  for (const [place, ids] of Object.entries(read("events/index.json"))) check(`events/${place}`, ids);
});

test("event files are valid", () => {
  for (const event of events) assert.deepEqual(validateEvent(event, settings.stats, catalog), [], event.id);
});

test("every text is written in every language", () => {
  // A text of an event can also be a list of variants.
  const check = (text, where) => {
    if (!Array.isArray(text)) return checkOne(text, where);
    assert.ok(text.length > 0, `${where}: empty list of texts`);
    text.forEach((variant, index) => checkOne(variant, `${where}, text ${index + 1}`));
  };
  const checkOne = (translations, where) => {
    for (const language of Object.keys(LANGUAGES)) {
      assert.ok(translations?.[language]?.trim(), `${where}: missing text in "${language}"`);
    }
  };
  for (const [key, text] of Object.entries(read("interface.json"))) check(text, key);
  for (const { id, name, description, usable = [] } of catalog.items) {
    check(name, id);
    if (description) check(description, `${id}, description`);
    for (const { text } of [usable].flat()) if (text) check(text, `${id}, usable`);
  }
  for (const { id, name, description } of catalog.traits) {
    check(name, id);
    check(description, id);
  }
  for (const event of events) {
    check(event.text, event.id);
    for (const option of event.options.filter(isActive)) {
      check(option.label, `${event.id}, ${option.id}`);
      for (const outcome of option.roll ? ["success", "failure"] : ["result"]) {
        check(option[outcome].text, `${event.id}, ${option.id}, ${outcome}`);
      }
    }
  }
});
