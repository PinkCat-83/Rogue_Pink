// Items that the player can use from the inventory: the ones with `usable`. It tells what
// they give or take, such as { "health": [30, 40] }, or is a list of results, each with
// its `chance`, and only one of them happens. A result may have a `text`. With `spent_on_use`,
// using it spends all its uses at once.
// Besides resources and stats, what it does can have:
// - random_stats: { raise: 2, lower: 1 }, or only one of them: changes stats drawn at random. The one that
//   goes down is never the one that goes up.
// - replaces_light: the id of a light source, which takes the place of the one that is carried, if any
// - becomes: the id of the item that it turns into. It is gone, even with uses left, and the new one
//   takes its place.
// - shows_chances: true to see the real chance of each option for the rest of the adventure
// Pure rules: nothing here knows about the screen or the language.

import { drawBonusStats, LIGHT_SLOT } from "./character.js";
import {
  amountProblems, chanceProblems, changeCharacter, RESOURCES, rollAmount, rollResult,
} from "./resources.js";

const SPECIAL_EFFECTS = ["random_stats", "replaces_light", "becomes", "shows_chances"];
const RANDOM_CHANGES = ["raise", "lower"];

const isFilledObject = (value) => value !== null && typeof value === "object"
  && !Array.isArray(value) && Object.keys(value).length > 0;

// Whether nobody knows what an item does until it is used.
export const isUnpredictable = ({ usable }) => Array.isArray(usable);

// Problems with the effects that only the use of an item can have.
function specialProblems(result, items) {
  const { random_stats: random, replaces_light: light, becomes, shows_chances: shows } = result;
  const isRandomRight = random === undefined || (isFilledObject(random) && Object.entries(random)
    .every(([key, amount]) => RANDOM_CHANGES.includes(key) && Number.isInteger(amount) && amount > 0));
  return [
    ...(isRandomRight ? [] : ['random_stats must be like { "raise": 2, "lower": 1 }, with whole numbers over 0']),
    ...(light === undefined || items.some(({ id, slot }) => id === light && slot === LIGHT_SLOT)
      ? [] : [`replaces_light must be the id of a light source, not ${light}`]),
    ...(becomes === undefined || items.some(({ id }) => id === becomes)
      ? [] : [`becomes must be the id of an item, not ${becomes}`]),
    ...(shows === undefined || shows === true ? [] : ["shows_chances can only be true"]),
  ];
}

// Returns a list of problems with what the items do when they are used.
export function validateUsable(items, stats) {
  const spentProblems = items.filter((item) => item.spent_on_use !== undefined
    && (typeof item.spent_on_use !== "boolean" || item.usable === undefined))
    .map(({ id }) => `${id}: spent_on_use must be true or false, in an item with usable`);
  return [...spentProblems, ...items.filter((item) => item.usable !== undefined).flatMap((item) => {
    const { id, usable } = item;
    const results = [usable].flat();
    if (results.length === 0 || !results.every(isFilledObject)) {
      return [`${id}: usable must be like { "health": [30, 40] } or a list of results`];
    }
    const others = ["text", ...SPECIAL_EFFECTS, ...(isUnpredictable(item) ? ["chance"] : [])];
    return [
      ...results.flatMap((result) => amountProblems(result, stats, others)),
      ...results.flatMap((result) => specialProblems(result, items)),
      ...(isUnpredictable(item) ? chanceProblems(results) : []),
    ].map((problem) => `${id}: usable: ${problem}`);
  })];
}

// Whether using an item is worth it: at least one of the things that it gives is not
// full. One that only takes, or whose effect is unknown, can always be used.
export function isUseful(item, character) {
  if (isUnpredictable(item)) return true;
  const { usable } = item;
  if (usable.random_stats || usable.replaces_light || usable.becomes) return true;
  if (usable.shows_chances && !character.seesChances) return true;
  const given = [...RESOURCES, ...Object.keys(character.stats)]
    .filter((name) => [usable[name] ?? 0].flat().at(-1) > 0);
  return (given.length === 0 && !usable.shows_chances)
    || given.some((name) => character.valueOf(name) < (character.highest[name] ?? Infinity));
}

// Draws the stats that go up and down, as { luck: 2, charisma: -1 }. Only one that is over 0 can go down.
function drawStats({ raise, lower } = {}, { stats }, rng) {
  const raised = raise ? rng.pick(Object.keys(stats)) : null;
  const canLower = lower ? Object.keys(stats).filter((stat) => stat !== raised && stats[stat] > 0) : [];
  return {
    ...(raised && { [raised]: raise }),
    ...(canLower.length > 0 && { [rng.pick(canLower)]: -lower }),
  };
}

// The item that another one turns into. If it changes stats drawn at random, they are drawn now.
function makeBecome(id, character, rng) {
  const random = character.define(id).effects?.random_roll_bonus;
  return character.makeFound({ id, variation: 0, ...(random && drawBonusStats(random, rng)) });
}

// Uses an item, which has to be usable. One without `max_uses`, or with
// `spent_on_use`, is spent the first time.
// Returns:
// - result: its index, which is 0 if there is only one and -1 if nothing happens
// - changes: as in resolveOption
// - isSpent: whether the item is gone
// - lostItem and foundItem: the light source that is gone and the new one, as { id, variation }, or null
// - newItem: what the item has turned into, or null
// - hasRoom: false when the new item does not fit and was not taken
// - showsChances: whether the character sees the real chances from now on, and did not before
export function useItem(item, character, rng) {
  const result = isUnpredictable(item) ? rollResult(item.usable, rng) : 0;
  const effects = [item.usable].flat()[result] ?? {};
  const drawn = drawStats(effects.random_stats, character, rng);
  const changes = changeCharacter(
    character, (name) => rollAmount(effects[name] ?? 0, rng) + (drawn[name] ?? 0),
  );
  const newItem = effects.becomes ? makeBecome(effects.becomes, character, rng) : null;
  const isSingleUse = newItem || item.spent_on_use || !Number.isFinite(item.usesLeft);
  item.usesLeft = isSingleUse ? 0 : item.usesLeft - 1;
  const isSpent = item.usesLeft <= 0;
  const hasRoom = newItem === null || character.replaceItem(item, newItem);
  if (isSpent && !newItem) character.removeItem(item);
  // After spending the item, which may be the light source itself.
  const newLight = effects.replaces_light;
  const lostItem = newLight ? character.replaceLight(newLight) : null;
  const foundItem = newLight ? { id: newLight, variation: 0 } : null;
  const showsChances = effects.shows_chances === true && !character.seesChances;
  if (showsChances) character.seesChances = true;
  return { result, changes, isSpent, lostItem, foundItem, newItem, hasRoom, showsChances };
}
