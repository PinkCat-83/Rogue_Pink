// Events: which options are offered, die rolls and their consequences.
// Pure rules: nothing here knows about the screen or the language.

import {
  amountProblems, chanceProblems, changeCharacter, rollAmount, rollResult,
} from "./resources.js";

const ITEM_EFFECTS = ["lose_item_chance", "gain_item", "loot"];
const REQUIREMENTS = ["tag", "gold"];
// Where events happen. Each one is a folder in content/events/.
export const PLACES = ["corridor", "room", "both", "floor_change"];
// For the events that show all of them. The ones that draw them have no limit.
const MAX_OPTIONS = 5;
// Every event has it, besides its own options.
const DEFAULT_OPTION = "do_nothing";
// How many options of each kind are offered when they are drawn.
const DRAWN_ATTRIBUTE_OPTIONS = 2;
const DRAWN_SPECIFIC_OPTIONS = 2;

// An event may have one attribute option for each stat, the one it rolls. The rest of its
// options are specific. An attribute option that is turned off is kept in the file, but the
// game does not use it.
const isAttributeOption = (option) => option.attribute_option === true;
export const isActive = (option) => option.active !== false;

// Value of `picks_item` for an item of any category.
const ANY_ITEM = "any";

// Value of `icon` for an event that is not seen on the map.
export const NO_ICON = "none";

const tierOf = (item) => item.tier ?? 1;

// Items that an entry of `gain_item` stands for: the id of an item, such as
// "torch", or a category, such as { "tag": "sharp" }, which may ask for
// some tiers: { "tag": "sharp", "tiers": [1, 2] }.
function itemsMatching(entry, items) {
  if (typeof entry === "string") return items.filter((item) => item.id === entry);
  return items.filter((item) => item.tags?.includes(entry.tag)
    && (entry.tiers?.includes(tierOf(item)) ?? true));
}

// Picks an entry of `gain_item` first and then one of its items, so a category
// with many items is not more likely than a single item. Inside a category, the
// weight of its tier tells how often an item is found. Items that add a bonus to a
// roll may be better or worse than usual. The item with the id `excludedId` is left out,
// unless there is no other. Returns { id, variation }.
function pickItem(gainItem, items, rules, rng, excludedId = null) {
  const others = items.filter(({ id }) => id !== excludedId);
  const lists = (source) => [gainItem].flat().map((entry) => itemsMatching(entry, source))
    .filter((matching) => matching.length > 0);
  const possible = lists(others);
  const matching = rng.pick(possible.length > 0 ? possible : lists(items));
  const weightOf = (item) => rules.tiers.find(({ tier }) => tier === tierOf(item)).weight;
  const { id, bonus } = rng.pickWeighted(matching, weightOf);
  const variation = bonus === undefined ? 0
    : rng.pickWeighted(rules.item_variations, ({ weight }) => weight).bonus;
  return { id, variation };
}

// Problems with what a loot or the outcome of an event gives or takes.
// `others` are the keys that it can have besides resources and stats.
function effectProblems(effects, stats, items, others) {
  const problems = amountProblems(effects, stats, others);
  for (const entry of [effects.gain_item ?? []].flat()) {
    const mistyped = typeof entry === "object" && (!Array.isArray(entry.tiers ?? [])
      || Object.keys(entry).some((key) => !["tag", "tiers"].includes(key)));
    if (mistyped) {
      problems.push(`${JSON.stringify(entry)} must be like { "tag": "sharp", "tiers": [1, 2] }`);
    } else if (itemsMatching(entry, items).length === 0) {
      problems.push(`no item matches ${JSON.stringify(entry)}`);
    }
  }
  return problems;
}

// Returns a list of problems with the tiers of the items.
export function validateTiers(items, rules) {
  return items.filter((item) => !rules.tiers.some(({ tier }) => tier === tierOf(item)))
    .map((item) => `${item.id}: unknown tier ${item.tier}`);
}

// Returns a list of problems in the predefined loots.
export function validateLoot(loot, stats, items) {
  return Object.entries(loot).flatMap(([id, results]) => [
    ...results.flatMap((result) => effectProblems(result, stats, items, ["chance", "gain_item"])),
    ...chanceProblems(results),
  ].map((problem) => `${id}: ${problem}`));
}

// Problems with which options are attribute options and which of those are turned on.
function attributeProblems(options) {
  const problems = [];
  const stats = options.filter(isAttributeOption).map(({ roll }) => roll?.stat);
  if (new Set(stats).size !== stats.length) problems.push("two attribute options roll the same stat");
  for (const option of options) {
    for (const key of ["attribute_option", "active"]) {
      if (!["boolean", "undefined"].includes(typeof option[key])) {
        problems.push(`${option.id}: ${key} must be true or false`);
      }
    }
    if (!isAttributeOption(option)) {
      if (!isActive(option)) problems.push(`${option.id}: only an attribute option can be turned off`);
      continue;
    }
    if (option.id === DEFAULT_OPTION) problems.push(`${DEFAULT_OPTION} cannot be an attribute option`);
    if (!option.roll) problems.push(`${option.id}: an attribute option needs a roll`);
    if (option.requires) problems.push(`${option.id}: an attribute option cannot require anything`);
  }
  return problems;
}

// Returns a list of problems in an event file. An empty list means it is valid.
export function validateEvent(event, stats, { items, loot }) {
  const problems = [];
  const allOptions = event.options ?? [];
  const options = allOptions.filter(isActive);
  const ids = allOptions.map((option) => option.id);
  if (!Number.isInteger(event.min_floor)) problems.push("min_floor must be a whole number");
  if (event.max_floor !== undefined
    && !(Number.isInteger(event.max_floor) && event.max_floor >= event.min_floor)) {
    problems.push("max_floor must be a whole number, not lower than min_floor");
  }
  if (!PLACES.includes(event.place)) problems.push(`unknown place ${event.place}`);
  if (!["boolean", "undefined"].includes(typeof event.persistent_event)) {
    problems.push("persistent_event must be true or false");
  }
  if (event.icon !== undefined && (typeof event.icon !== "string" || event.icon === "")) {
    problems.push(`icon must be the name of an image or "${NO_ICON}"`);
  }
  const { picks_item: picked } = event;
  if (picked !== undefined && picked !== ANY_ITEM
    && !items.some((item) => !item.slot && item.tags?.includes(picked))) {
    problems.push(`picks_item must be "${ANY_ITEM}" or the tag of an item that is carried, not ${picked}`);
  }
  if (!ids.includes(DEFAULT_OPTION)) problems.push(`missing option ${DEFAULT_OPTION}`);
  if (new Set(ids).size !== ids.length) problems.push("repeated option id");
  if (options.length < 2) problems.push(`needs some option besides ${DEFAULT_OPTION}`);
  if (options.length > MAX_OPTIONS + 1 && !options.some(isAttributeOption)) {
    problems.push(`more than ${MAX_OPTIONS} options need some attribute option`);
  }
  problems.push(...attributeProblems(allOptions));
  for (const option of options) {
    if (option.id === DEFAULT_OPTION && option.requires) {
      problems.push(`${DEFAULT_OPTION} cannot require anything`);
    }
    for (const key of Object.keys(option.requires ?? {})) {
      if (!REQUIREMENTS.includes(key)) problems.push(`${option.id}: unknown requirement ${key}`);
    }
    const tag = option.requires?.tag;
    if (tag && !items.some((item) => item.tags?.includes(tag))) {
      problems.push(`${option.id}: no item has the tag ${tag}`);
    }
    if (tag && picked !== undefined) {
      problems.push(`${option.id}: use either picks_item in the event or a required tag`);
    }
    if (option.roll && !stats.includes(option.roll.stat)) {
      problems.push(`${option.id}: unknown stat ${option.roll.stat}`);
    }
    if (option.roll && !Number.isFinite(option.roll.difficulty)) {
      problems.push(`${option.id}: difficulty must be a number`);
    }
    for (const outcome of option.roll ? ["success", "failure"] : ["result"]) {
      if (!option[outcome]) problems.push(`${option.id}: missing ${outcome}`);
      const effects = option[outcome] ?? {};
      problems.push(...effectProblems(effects, stats, items, ["text", "removes_event", ...ITEM_EFFECTS])
        .map((problem) => `${option.id}: ${problem}`));
      if (!["boolean", "undefined"].includes(typeof effects.removes_event)) {
        problems.push(`${option.id}: removes_event must be true or false`);
      }
      if (effects.loot && !loot[effects.loot]) {
        problems.push(`${option.id}: unknown loot ${effects.loot}`);
      }
      if (effects.loot && effects.gain_item) {
        problems.push(`${option.id}: use either loot or gain_item`);
      }
    }
  }
  return problems;
}

// The carried items that an event with `picks_item` can be about.
const itemsToPick = ({ picks_item: picked }, character) =>
  (picked === ANY_ITEM ? character.items : character.itemsWithTag(picked));

// An event about an item of the character only happens if it carries one that fits.
export const canHappen = (event, character) =>
  event.picks_item === undefined || itemsToPick(event, character).length > 0;

// Picks at random the item that an event is about, or null if it is about none.
export const pickEventItem = (event, character, rng) =>
  (event.picks_item === undefined ? null : rng.pick(itemsToPick(event, character)));

// `place` is "corridor", "room" or "floor_change".
// Picks one of the events that have appeared the fewest times, so they do not
// repeat until all have been seen. `timesSeen` is a Map that it keeps updated.
export function pickEvent(events, place, floorNumber, timesSeen, rng) {
  const places = place === "floor_change" ? [place] : [place, "both"];
  const possible = events.filter(
    (event) => places.includes(event.place)
      && event.min_floor <= floorNumber && floorNumber <= (event.max_floor ?? Infinity),
  );
  if (possible.length === 0) return null;
  const times = (event) => timesSeen.get(event.id) ?? 0;
  const fewest = Math.min(...possible.map(times));
  const event = rng.pick(possible.filter((other) => times(other) === fewest));
  timesSeen.set(event.id, fewest + 1);
  return event;
}

// Call when an event that was picked will not happen after all, so it can be picked again.
export function returnEvent(event, timesSeen) {
  timesSeen.set(event.id, timesSeen.get(event.id) - 1);
}

function rollSucceeds(face, bonus, difficulty, rules) {
  if (face === rules.always_fails_on) return false;
  if (face === rules.always_succeeds_on) return true;
  return face + bonus >= difficulty;
}

const totalBonus = (option, item, character) =>
  character.rollBonus(option.roll.stat) + (item?.bonus ?? 0);

// Chance of success, from 0 to 1.
export function successChance(option, item, character, rules) {
  const bonus = totalBonus(option, item, character);
  let successes = 0;
  for (let face = 1; face <= rules.die_sides; face++) {
    if (rollSucceeds(face, bonus, option.roll.difficulty, rules)) successes++;
  }
  return successes / rules.die_sides;
}

// What is added to the difficulty of an event on a floor: 1 on the first floor below the
// one where it can start to appear and 1 more every few floors after that, up to a maximum.
function extraDifficulty(event, floorNumber, rules) {
  const floorsBelow = floorNumber - event.min_floor;
  return Math.min(
    Math.ceil(floorsBelow / rules.floors_per_extra_difficulty), rules.max_extra_difficulty,
  );
}

// The option as it is on a floor, where its roll may be harder.
function onFloor(option, event, floorNumber, rules) {
  if (!option.roll) return option;
  const extra = extraDifficulty(event, floorNumber, rules);
  return { ...option, roll: { ...option.roll, difficulty: option.roll.difficulty + extra } };
}

// The event with its options in a random order, which is their luck in the draw: the first
// ones are offered. It is done once, when the event is picked, so coming back to a persistent
// event does not draw again.
export const drawOrder = (event, rng) => ({ ...event, options: rng.shuffle(event.options) });

// The offers that come out of the draw, by the order of the options. An event without
// attribute options offers everything. An option whose item is carried goes before the
// other specific ones, so it is only left out by others like it.
function drawOffers(offers) {
  const attribute = offers.filter(({ option }) => isAttributeOption(option));
  if (attribute.length === 0) return offers;
  const specific = offers.filter(({ option }) => !isAttributeOption(option)
    && option.id !== DEFAULT_OPTION);
  return [
    ...offers.filter(({ option }) => option.id === DEFAULT_OPTION),
    ...attribute.slice(0, DRAWN_ATTRIBUTE_OPTIONS),
    ...[...specific.filter(({ item }) => item), ...specific.filter(({ item }) => !item)]
      .slice(0, DRAWN_SPECIFIC_OPTIONS),
  ];
}

// Options the character can choose on a floor: { option, item, risk }. The ones that need
// an item or gold it does not have are left out, before the draw. When several items fit, one
// is picked at random. `risk` is the id of a risk level, or null when nothing is rolled.
export function offerOptions(event, floorNumber, character, rules, rng) {
  return drawOffers(event.options.filter(isActive).flatMap((baseOption) => {
    const option = onFloor(baseOption, event, floorNumber, rules);
    let item = null;
    if (character.gold < (option.requires?.gold ?? 0)) return [];
    if (option.requires?.tag) {
      const fitting = character.itemsWithTag(option.requires.tag);
      if (fitting.length === 0) return [];
      item = rng.pick(fitting);
    }
    if (!option.roll) return [{ option, item, risk: null }];
    const chance = successChance(option, item, character, rules);
    const { id: risk } = rules.risk_levels.find((level) => chance >= level.min_chance);
    return [{ option, item, risk }];
  }));
}

// The options in the order they are shown: doing nothing is always the first and the rest
// are shuffled.
export function shuffleOffers(offers, rng) {
  const isDefault = ({ option }) => option.id === DEFAULT_OPTION;
  return [
    ...offers.filter(isDefault), ...rng.shuffle(offers.filter((offer) => !isDefault(offer))),
  ];
}

// What an event takes of a resource, once the character has saved some food. If it takes
// food, it always takes at least 1.
const afterSaving = (name, amount, character) => (name === "food" && amount < 0
  ? Math.min(-1, amount + character.eventFoodSaving) : amount);

// Rolls the die and applies the consequences to the character. `eventItem` is the item that
// the event is about, if any: it can be lost, but it neither helps with the roll nor wears
// out. Returns:
// - outcome: "success", "failure" or, when nothing is rolled, "result"
// - changes: list of { resource, amount, total } that really happened; it includes stats
// - lostItem: the item that is gone, or null
// - foundItem: { id, variation } of the item that was found, or null
// - hasRoom: false when the found item does not fit and was not taken
// - removesEvent: whether a persistent event has to disappear from the map
export function resolveOption({ option, item }, character, rules, rng, eventItem = null) {
  let outcome = "result";
  if (option.roll) {
    const face = rng.int(1, rules.die_sides);
    const bonus = totalBonus(option, item, character);
    outcome = rollSucceeds(face, bonus, option.roll.difficulty, rules) ? "success" : "failure";
  }
  const effects = option[outcome];
  const { items, loot } = character.catalog;
  const results = loot[effects.loot];
  const found = results?.[rollResult(results, rng)] ?? {};
  const changes = changeCharacter(character, (name) => afterSaving(
    name, rollAmount(effects[name] ?? 0, rng) + rollAmount(found[name] ?? 0, rng), character,
  ));

  let lostItem = null;
  if (item) {
    item.usesLeft--;
    // A worn-out item is always gone, whatever the event says.
    if (rng.chance(effects.lose_item_chance ?? 0) || item.usesLeft <= 0) {
      character.removeItem(item);
      lostItem = item;
    }
  } else if (eventItem && rng.chance(effects.lose_item_chance ?? 0)) {
    character.removeItem(eventItem);
    lostItem = eventItem;
  }
  // After losing the used item, so its place can be taken.
  const gainItem = effects.gain_item ?? found.gain_item;
  // An item that is traded is never traded for another one like it.
  const tradedId = lostItem && lostItem === eventItem ? lostItem.id : null;
  const foundItem = gainItem ? pickItem(gainItem, items, rules, rng, tradedId) : null;
  const hasRoom = foundItem === null || character.addItem(foundItem.id, foundItem.variation);
  const removesEvent = effects.removes_event === true;
  return { outcome, changes, lostItem, foundItem, hasRoom, removesEvent };
}
