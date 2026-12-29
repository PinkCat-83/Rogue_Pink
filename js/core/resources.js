// What events, loots and items can change of the character: resources and stats, by a
// number or a random amount. A change in a stat lasts for the rest of the adventure.
// Pure rules: nothing here knows about the screen or the language.

export const RESOURCES = ["health", "sanity", "food", "gold", "light"];

// An amount is a number or a range to pick from at random, such as [5, 15].
const isAmount = (amount) => Number.isFinite(amount) || (Array.isArray(amount)
  && amount.length === 2 && amount.every(Number.isInteger) && amount[0] <= amount[1]);

export const rollAmount = (amount, rng) => (Array.isArray(amount) ? rng.int(...amount) : amount);

// Problems with what `effects` gives or takes. `stats` are the ids of the stats and
// `others` the keys that it can have besides them and the resources.
export function amountProblems(effects, stats, others) {
  const names = [...RESOURCES, ...stats];
  return [
    ...names.filter((name) => name in effects && !isAmount(effects[name]))
      .map((name) => `${name} must be a number or a range such as [5, 15]`),
    ...Object.keys(effects).filter((key) => !names.includes(key) && !others.includes(key))
      .map((key) => `unknown effect ${key}`),
  ];
}

// Changes each resource and stat by `amountOf(name)`. Returns the list of
// { resource, amount, total } that really happened, where `resource` can be a stat.
export const changeCharacter = (character, amountOf) =>
  [...RESOURCES, ...Object.keys(character.stats)]
    .map((resource) => ({ resource, amount: character.change(resource, amountOf(resource)) }))
    .map((change) => ({ ...change, total: character.valueOf(change.resource) }))
    .filter(({ amount }) => amount !== 0);

// --- Lists of results -----------------------------------------------------

// Only one of the results of a list happens. Their chances are percentages; if they
// add up to less than 100, the rest of the times there is nothing.

export function chanceProblems(results) {
  const problems = [];
  if (!results.every(({ chance }) => chance > 0)) problems.push("every result needs a chance");
  if (results.reduce((sum, { chance }) => sum + chance, 0) > 100) {
    problems.push("the chances add up to more than 100");
  }
  return problems;
}

// Returns the index of the result, or -1 for nothing.
export function rollResult(results, rng) {
  let left = rng.next() * 100;
  return results.findIndex(({ chance }) => (left -= chance) < 0);
}
