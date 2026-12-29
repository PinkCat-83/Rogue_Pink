// Items that the player can use from the inventory: the ones with `usable`. It tells what
// they give or take, such as { "health": [30, 40] }, or is a list of results, each with
// its `chance`, and only one of them happens. A result may have a `text`.
// Pure rules: nothing here knows about the screen or the language.

import {
  amountProblems, chanceProblems, changeCharacter, RESOURCES, rollAmount, rollResult,
} from "./resources.js";

const isFilledObject = (value) => value !== null && typeof value === "object"
  && !Array.isArray(value) && Object.keys(value).length > 0;

// Whether nobody knows what an item does until it is used.
export const isUnpredictable = ({ usable }) => Array.isArray(usable);

// Returns a list of problems with what the items do when they are used.
export function validateUsable(items, stats) {
  return items.filter((item) => item.usable !== undefined).flatMap((item) => {
    const { id, usable } = item;
    const results = [usable].flat();
    if (results.length === 0 || !results.every(isFilledObject)) {
      return [`${id}: usable must be like { "health": [30, 40] } or a list of results`];
    }
    const others = isUnpredictable(item) ? ["text", "chance"] : ["text"];
    return [
      ...results.flatMap((result) => amountProblems(result, stats, others)),
      ...(isUnpredictable(item) ? chanceProblems(results) : []),
    ].map((problem) => `${id}: usable: ${problem}`);
  });
}

// Whether using an item is worth it: at least one of the things that it gives is not
// full. One that only takes, or whose effect is unknown, can always be used.
export function isUseful(item, character) {
  if (isUnpredictable(item)) return true;
  const { usable } = item;
  const given = [...RESOURCES, ...Object.keys(character.stats)]
    .filter((name) => [usable[name] ?? 0].flat().at(-1) > 0);
  return given.length === 0
    || given.some((name) => character.valueOf(name) < (character.highest[name] ?? Infinity));
}

// Uses an item, which has to be usable. One without `max_uses` is spent the first time.
// Returns { result, changes, isSpent }: the index of the result, which is 0 if there is
// only one and -1 if nothing happens, and the changes as in resolveOption.
export function useItem(item, character, rng) {
  const result = isUnpredictable(item) ? rollResult(item.usable, rng) : 0;
  const effects = [item.usable].flat()[result] ?? {};
  const changes = changeCharacter(character, (name) => rollAmount(effects[name] ?? 0, rng));
  item.usesLeft = Number.isFinite(item.usesLeft) ? item.usesLeft - 1 : 0;
  const isSpent = item.usesLeft <= 0;
  if (isSpent) character.removeItem(item);
  return { result, changes, isSpent };
}
