// Events: which options are offered, die rolls and their consequences.
// Pure rules: nothing here knows about the screen or the language.

import { drawBonusStats, isJewel } from "./character.js";
import {
  amountProblems, chanceProblems, changeCharacter, rollAmount, rollResult,
} from "./resources.js";

const ITEM_EFFECTS = ["lose_item_chance", "gain_item", "loot"];
const REQUIREMENTS = ["tag", "gold"];
// Where events happen. Each one is a folder in content/events/. The ones of "chained" are
// never found: they only happen when another event starts them.
export const PLACES = ["corridor", "room", "both", "floor_change", "chained"];
// Every event has it, besides its own options.
const DEFAULT_OPTION = "do_nothing";
// How many attribute options that use no item are offered: the first number, or the second one
// when there are already that many options that use an item.
const ATTRIBUTE_OPTIONS = 2;
const FEWER_ATTRIBUTE_OPTIONS = 1;
const SPECIFIC_OPTIONS = 2;

// An event has one attribute option for each stat, the one it rolls. It can be chosen without
// an item or, for each category in its `with_item`, with one of that category. The rest of the
// options are specific.
const isAttributeOption = (option) => option.attribute_option === true;

// Whether a text, or every variant of it, has words in some language.
function hasWords(text) {
  const variants = [text ?? []].flat();
  return variants.length > 0
    && variants.every((variant) => Object.values(variant ?? {}).some((words) => String(words).trim()));
}

// The game leaves out the attribute options whose texts are not finished, so an event can be
// played before it has all of them.
const isWritten = ({ label, success, failure }) =>
  [label, success?.text, failure?.text].every(hasWords);

// An attribute option as it is chosen with an item: one for each category that it admits, with
// the shape of any other option. Without its own difficulty, it has the one of the attribute.
const optionsWithItem = ({ roll, with_item: versions = [] }) => versions.map(
  ({ tag, difficulty = roll?.difficulty, ...version }) =>
    ({ ...version, requires: { tag }, roll: { ...roll, difficulty } }),
);

// Everything that can be chosen in an event, as options with their own id, requirements, texts
// and outcomes.
export const playableOptions = ({ options }) => options.flatMap((option) => (
  isAttributeOption(option) ? [option, ...optionsWithItem(option)].filter(isWritten) : [option]));

// Instead of a category, an item of any of them. In `picks_item`, it is one of the inventory, picked at
// random. In the `requires.tag` of an option, it is one of everything that is carried, and the player
// chooses it.
const ANY_ITEM = "any";

// Whether the player chooses any item for an option, instead of one of some category.
export const takesAnyItem = ({ requires }) => requires?.tag === ANY_ITEM;

// Value of `icon` for an event that is not seen on the map.
export const NO_ICON = "none";

const tierOf = (item) => item.tier ?? 1;

// Items that an entry of `gain_item` stands for: the id of an item, such as
// "torch", or a category, such as { "tag": "sharp" }, which may ask for
// some tiers: { "tag": "sharp", "tiers": [1, 2] }. An item with `only_by_name` never comes out of a category.
function itemsMatching(entry, items) {
  if (typeof entry === "string") return items.filter((item) => item.id === entry);
  return items.filter((item) => !item.only_by_name && item.tags?.includes(entry.tag)
    && (entry.tiers?.includes(tierOf(item)) ?? true));
}

// Another item of the category of an entry, `tierBonus` tiers over the one that was drawn. If there is
// none, the closest tier below it; if there is none better either, or the entry is a single item, the same one.
function raiseTier(drawn, entry, items, tierBonus, rng) {
  if (typeof entry === "string") return drawn;
  for (let tier = tierOf(drawn) + tierBonus; tier > tierOf(drawn); tier--) {
    const better = itemsMatching({ tag: entry.tag, tiers: [tier] }, items);
    if (better.length > 0) return rng.pick(better);
  }
  return drawn;
}

// Picks an entry of `gain_item` first and then one of its items, so a category
// with many items is not more likely than a single item. Inside a category, the
// weight of its tier tells how often an item is found. Items that add a bonus to a
// roll may be better or worse than usual, and the ones with `random_roll_bonus` raise one of their
// stats, all equally likely, and may change another one. The item with the id `excludedId` is left out,
// unless there is no other. An entry that no item matches yet is skipped; if none is left,
// nothing is found. With `tierBonus`, what comes out of a category is changed for another item of it
// that many tiers higher, or as many as there are. Returns what toNote would
// of the item, or null.
function pickItem(gainItem, items, rules, rng, { excludedId = null, tierBonus = 0 } = {}) {
  const others = items.filter(({ id }) => id !== excludedId);
  const lists = (source) => [gainItem].flat()
    .map((entry) => ({ entry, matching: itemsMatching(entry, source) }))
    .filter(({ matching }) => matching.length > 0);
  const possible = [lists(others), lists(items)].find((found) => found.length > 0);
  if (!possible) return null;
  const { entry, matching } = rng.pick(possible);
  const weightOf = (item) => rules.tiers.find(({ tier }) => tier === tierOf(item)).weight;
  const drawn = rng.pickWeighted(matching, weightOf);
  const { id, bonus, effects } = tierBonus > 0 ? raiseTier(drawn, entry, others, tierBonus, rng) : drawn;
  const variation = bonus === undefined ? 0
    : rng.pickWeighted(rules.item_variations, ({ weight }) => weight).bonus;
  const random = effects?.random_roll_bonus;
  return { id, variation, ...(random && drawBonusStats(random, rng)) };
}

// Problems with what a loot or the outcome of an event gives or takes.
// `others` are the keys that it can have besides resources and stats. A category that no item
// matches yet is not a problem: it is skipped until there is one.
function effectProblems(effects, stats, items, others) {
  const problems = amountProblems(effects, stats, others);
  for (const entry of [effects.gain_item ?? []].flat()) {
    const mistyped = typeof entry !== "string" && (typeof entry?.tag !== "string"
      || !Array.isArray(entry.tiers ?? []) || Object.keys(entry).some((key) => !["tag", "tiers"].includes(key)));
    if (mistyped) {
      problems.push(`${JSON.stringify(entry)} must be like { "tag": "sharp", "tiers": [1, 2] }`);
    } else if (typeof entry === "string" && itemsMatching(entry, items).length === 0) {
      problems.push(`unknown item ${entry}`);
    }
  }
  return problems;
}

// Returns a list of problems with how the items are found: their tiers and `only_by_name`.
export function validateTiers(items, rules) {
  return items.flatMap((item) => [
    ...(rules.tiers.some(({ tier }) => tier === tierOf(item)) ? [] : [`${item.id}: unknown tier ${item.tier}`]),
    ...(["boolean", "undefined"].includes(typeof item.only_by_name)
      ? [] : [`${item.id}: only_by_name must be true or false`]),
  ]);
}

// Returns a list of problems with the items that raise a stat drawn at random.
export function validateRandomBonuses(items, stats) {
  return items.filter(({ effects }) => effects?.random_roll_bonus !== undefined).flatMap(({ id, effects }) => {
    const { amount, other_amount: otherAmount, stats: possible } = effects.random_roll_bonus ?? {};
    const isList = Array.isArray(possible) && possible.length > 0;
    const hasOther = otherAmount !== undefined;
    return [
      ...(Number.isFinite(amount) && amount !== 0 ? [] : ["amount must be a number other than 0"]),
      ...(!hasOther || (Number.isFinite(otherAmount) && otherAmount !== 0)
        ? [] : ["other_amount must be a number other than 0"]),
      // The name of the item only tells the second stat if it goes up, so the first one has to.
      ...(hasOther && amount < 0 ? ["with other_amount, amount must be over 0"] : []),
      ...(hasOther && isList && new Set(possible).size < 2 ? ["with other_amount, there must be two stats or more"] : []),
      ...(isList ? possible.filter((stat) => !stats.includes(stat)).map((stat) => `unknown stat ${stat}`)
        : ["stats must be a list with some stat"]),
      ...(isList && new Set(possible).size !== possible.length ? ["a stat is repeated"] : []),
    ].map((problem) => `${id}: random_roll_bonus: ${problem}`);
  });
}

// Returns a list of problems with the items that open things, such as the keys.
export function validateKeys(items) {
  return items.flatMap(({ id, open_chance: chance, found_tier_bonus: tierBonus }) => [
    ...(chance === undefined || (Number.isFinite(chance) && chance > 0 && chance <= 100)
      ? [] : ["open_chance must be a number over 0, up to 100"]),
    ...(tierBonus === undefined || (Number.isInteger(tierBonus) && tierBonus > 0)
      ? [] : ["found_tier_bonus must be a whole number over 0"]),
  ].map((problem) => `${id}: ${problem}`));
}

// Whether every item that an option can use has its own chance, so its roll needs neither a stat nor
// a difficulty.
function isDecidedByItem({ requires }, items) {
  const usable = items.filter((item) => !isJewel(item) && item.tags?.includes(requires?.tag));
  return usable.length > 0 && usable.every((item) => item.open_chance !== undefined);
}

// Returns a list of problems in the predefined loots.
export function validateLoot(loot, stats, items) {
  return Object.entries(loot).flatMap(([id, results]) => [
    ...results.flatMap((result) => effectProblems(result, stats, items, ["chance", "gain_item"])),
    ...chanceProblems(results),
  ].map((problem) => `${id}: ${problem}`));
}

// Problems with the categories of items that an attribute option admits.
function withItemProblems({ id, with_item: versions }, items) {
  if (!Array.isArray(versions)) return [`${id}: with_item must be a list`];
  const tags = versions.map(({ tag }) => tag);
  return [
    ...tags.filter((tag) => !items.some((item) => !isJewel(item) && item.tags?.includes(tag)))
      .map((tag) => `${id}: no item that is carried has the tag ${tag}`),
    ...(new Set(tags).size !== tags.length ? [`${id}: with_item repeats a tag`] : []),
    ...versions.filter((version) => !version.id).map(({ tag }) => `${id}: with_item ${tag} needs an id`),
    ...versions.filter(({ requires, roll }) => requires || roll)
      .map((version) => `${version.id}: with_item cannot have requires or roll`),
  ];
}

// Problems with the attribute options. The ones that are missing are none: the event can be
// played without them.
function attributeProblems(options, items) {
  const problems = [];
  const stats = options.filter(isAttributeOption).map(({ roll }) => roll?.stat);
  if (new Set(stats).size !== stats.length) problems.push("two attribute options roll the same stat");
  for (const option of options) {
    if (!["boolean", "undefined"].includes(typeof option.attribute_option)) {
      problems.push(`${option.id}: attribute_option must be true or false`);
    }
    if (!isAttributeOption(option)) {
      if (option.with_item) problems.push(`${option.id}: only an attribute option can have with_item`);
      continue;
    }
    if (option.id === DEFAULT_OPTION) problems.push(`${DEFAULT_OPTION} cannot be an attribute option`);
    if (!option.roll) problems.push(`${option.id}: an attribute option needs a roll`);
    if (option.requires) problems.push(`${option.id}: an attribute option cannot require anything`);
    if (option.with_item) problems.push(...withItemProblems(option, items));
  }
  return problems;
}

const outcomesOf = (option) => (option.roll ? ["success", "failure"] : ["result"]);

// Returns a list of problems in the events that start other events, once all of them are known.
export function validateChains(events) {
  const ids = new Set(events.map(({ id }) => id));
  const startedBy = (option) => outcomesOf(option).map((outcome) => option[outcome]?.starts_event);
  const problems = events.flatMap((event) => playableOptions(event).flatMap((option) =>
    startedBy(option).filter((started) => started !== undefined && !ids.has(started))
      .map((started) => `${event.id}: ${option.id}: unknown event ${started}`)));
  // An event can lead back to itself, but the player needs a way out that does not depend on
  // what is carried. `endless` loses, again and again, the events that lead out of it.
  const endless = new Set(ids);
  const hasWayOut = (event) => playableOptions(event).some((option) => !option.requires
    && startedBy(option).some((started) => !endless.has(started)));
  let size;
  do {
    size = endless.size;
    for (const event of events) if (hasWayOut(event)) endless.delete(event.id);
  } while (endless.size < size);
  return [...problems, ...[...endless].map((id) => `${id}: the events that it starts never end`)];
}

// Returns a list of problems in an event file. An empty list means it is valid.
export function validateEvent(event, stats, { items, loot }) {
  const problems = [];
  const allOptions = event.options ?? [];
  const structure = attributeProblems(allOptions, items);
  // What is not well formed cannot be checked any further.
  if (structure.length > 0) return structure;
  const options = playableOptions({ options: allOptions });
  const ids = allOptions.flatMap(({ id, with_item: versions = [] }) => [id, ...versions.map((version) => version.id)]);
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
    && !items.some((item) => !isJewel(item) && item.tags?.includes(picked))) {
    problems.push(`picks_item must be "${ANY_ITEM}" or the tag of an item that is carried, not ${picked}`);
  }
  if (!ids.includes(DEFAULT_OPTION)) problems.push(`missing option ${DEFAULT_OPTION}`);
  if (new Set(ids).size !== ids.length) problems.push("repeated option id");
  if (options.length < 2) problems.push(`needs some option besides ${DEFAULT_OPTION}`);
  for (const option of options) {
    if (option.id === DEFAULT_OPTION && option.requires) {
      problems.push(`${DEFAULT_OPTION} cannot require anything`);
    }
    for (const key of Object.keys(option.requires ?? {})) {
      if (!REQUIREMENTS.includes(key)) problems.push(`${option.id}: unknown requirement ${key}`);
    }
    const tag = option.requires?.tag;
    if (tag && !takesAnyItem(option) && !items.some((item) => item.tags?.includes(tag))) {
      problems.push(`${option.id}: no item has the tag ${tag}`);
    }
    if (tag && picked !== undefined) {
      problems.push(`${option.id}: use either picks_item in the event or an item in the option`);
    }
    const needsStat = option.roll && !isDecidedByItem(option, items);
    if (needsStat && !stats.includes(option.roll.stat)) {
      problems.push(`${option.id}: unknown stat ${option.roll.stat}`);
    }
    if (needsStat && !Number.isFinite(option.roll.difficulty)) {
      problems.push(`${option.id}: difficulty must be a number`);
    }
    for (const outcome of outcomesOf(option)) {
      if (!option[outcome]) problems.push(`${option.id}: missing ${outcome}`);
      const effects = option[outcome] ?? {};
      problems.push(...effectProblems(
        effects, stats, items, ["text", "removes_event", "starts_event", ...ITEM_EFFECTS],
      ).map((problem) => `${option.id}: ${problem}`));
      if (!["boolean", "undefined"].includes(typeof effects.removes_event)) {
        problems.push(`${option.id}: removes_event must be true or false`);
      }
      if (!["string", "undefined"].includes(typeof effects.starts_event)) {
        problems.push(`${option.id}: starts_event must be the id of an event`);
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

// The carried items that an event with `picks_item` can be about. "Any" is only about the inventory,
// so neither the light source nor the backpack is taken by chance.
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

// The event that an outcome starts, or null if there is none or it cannot happen now. Its
// place and its floors do not matter, and it does not count as seen.
export function startEvent(events, id, character, rng) {
  const event = events.find((other) => other.id === id);
  return event && canHappen(event, character) ? drawOrder(event, rng) : null;
}

function rollSucceeds(face, bonus, difficulty, rules) {
  if (face === rules.always_fails_on) return false;
  if (face === rules.always_succeeds_on) return true;
  return face + bonus >= difficulty;
}

const totalBonus = (option, item, character) =>
  character.rollBonus(option.roll.stat) + (item?.bonus ?? 0);

// Chance of success, from 0 to 1. The one of a key replaces the roll of the stat.
export function successChance(option, item, character, rules) {
  if (item?.open_chance !== undefined) return item.open_chance / 100;
  const bonus = totalBonus(option, item, character);
  let successes = 0;
  for (let face = 1; face <= rules.die_sides; face++) {
    if (rollSucceeds(face, bonus, option.roll.difficulty, rules)) successes++;
  }
  return successes / rules.die_sides;
}

// What is added to the difficulty of an event on a floor: 1 on the first floor below the
// one where it can start to appear and 1 more every few floors after that, up to a maximum.
// An event started by another one may happen above its first floor, where nothing is added.
function extraDifficulty(event, floorNumber, rules) {
  const floorsBelow = Math.max(0, floorNumber - event.min_floor);
  return Math.min(
    Math.ceil(floorsBelow / rules.floors_per_extra_difficulty), rules.max_extra_difficulty,
  );
}

// The option as it is on a floor, where its roll may be harder.
function onFloor(option, event, floorNumber, rules) {
  // With a key, it may have no difficulty.
  if (option.roll?.difficulty === undefined) return option;
  const extra = extraDifficulty(event, floorNumber, rules);
  return { ...option, roll: { ...option.roll, difficulty: option.roll.difficulty + extra } };
}

// The event with its options in a random order, which is their luck in the draw: the first
// ones are offered. It is done once, when the event is picked, so coming back to a persistent
// event does not draw again.
export const drawOrder = (event, rng) => ({ ...event, options: rng.shuffle(event.options) });

// The carried items that an option can use, or a single null if it uses none. Jewels are worn, so they
// only count when any item does.
function itemsFor(option, character) {
  if (takesAnyItem(option)) return character.belongings;
  const tag = option.requires?.tag;
  return tag ? character.itemsWithTag(tag) : [null];
}

// The option as the character can choose it on a floor: { option, uses }, with a use for each
// item that fits, or a single one without item. Each one is { item, risk, chance }, where `risk` is the
// id of a risk level and `chance` goes from 0 to 1, or both are null when nothing is rolled. Returns
// null if it lacks the item or the gold.
function makeOffer(baseOption, event, floorNumber, character, rules) {
  const option = onFloor(baseOption, event, floorNumber, rules);
  const { gold = 0 } = option.requires ?? {};
  const items = itemsFor(option, character);
  if (character.gold < gold || items.length === 0) return null;
  const useOf = (item) => {
    if (!option.roll) return { item, risk: null, chance: null };
    const chance = successChance(option, item, character, rules);
    return { item, risk: rules.risk_levels.find((level) => chance >= level.min_chance).id, chance };
  };
  return { option, uses: items.map(useOf) };
}

// Options the character can choose on a floor, as { option, uses }: doing nothing, every
// attribute option that can use an item that is carried, some of the other attributes without
// item and some specific ones. The draws follow the order of the options.
export function offerOptions(event, floorNumber, character, rules) {
  const makeOffers = (options) => options
    .map((option) => makeOffer(option, event, floorNumber, character, rules)).filter(Boolean);
  const isDefault = ({ id }) => id === DEFAULT_OPTION;
  const attributes = event.options.filter(isAttributeOption).map((option) => ({
    option, offers: makeOffers(optionsWithItem(option).filter(isWritten)),
  }));
  const withItem = attributes.flatMap(({ offers }) => offers);
  // An attribute that already uses an item does not come out without it too.
  const withoutItem = attributes.filter(({ offers }) => offers.length === 0)
    .map(({ option }) => option).filter(isWritten);
  const specific = event.options.filter((option) => !isAttributeOption(option) && !isDefault(option));
  return [
    ...makeOffers(event.options.filter(isDefault)),
    ...withItem,
    ...makeOffers(withoutItem)
      .slice(0, withItem.length < ATTRIBUTE_OPTIONS ? ATTRIBUTE_OPTIONS : FEWER_ATTRIBUTE_OPTIONS),
    ...makeOffers(specific).slice(0, SPECIFIC_OPTIONS),
  ];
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

// Whether an option with a roll goes well: by the chance of the item that it uses, if it is a key, or
// by the die.
function rollOption(option, item, character, rules, rng) {
  if (item?.open_chance !== undefined) return rng.next() * 100 < item.open_chance;
  const face = rng.int(1, rules.die_sides);
  return rollSucceeds(face, totalBonus(option, item, character), option.roll.difficulty, rules);
}

// Rolls the die and applies the consequences to the character. `item` is the one that the option
// uses, or null. `roll` tells whether it goes well, and is only changed to try events. `eventItem` is the item that
// the event is about, if any: it can be lost, but it neither helps with the roll nor wears
// out. Returns:
// - outcome: "success", "failure" or, when nothing is rolled, "result"
// - changes: list of { resource, amount, total } that really happened; it includes stats
// - lostItem: the item that is gone, or null
// - foundItem: the item that was found, as toNote tells it, or null
// - hasRoom: false when the found item does not fit and was not taken
// - removesEvent: whether a persistent event has to disappear from the map
// - startedId: the id of the event that comes next, or null
export function resolveOption(
  { option, item }, character, rules, rng, eventItem = null, roll = rollOption,
) {
  let outcome = "result";
  if (option.roll) outcome = roll(option, item, character, rules, rng) ? "success" : "failure";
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
  const excludedId = lostItem && lostItem === eventItem ? lostItem.id : null;
  // Some keys make what is found better, but only if they open.
  const tierBonus = outcome === "failure" ? 0 : item?.found_tier_bonus ?? 0;
  const foundItem = gainItem ? pickItem(gainItem, items, rules, rng, { excludedId, tierBonus }) : null;
  const hasRoom = foundItem === null || character.placeItem(character.makeFound(foundItem));
  const removesEvent = effects.removes_event === true;
  const startedId = effects.starts_event ?? null;
  return { outcome, changes, lostItem, foundItem, hasRoom, removesEvent, startedId };
}
