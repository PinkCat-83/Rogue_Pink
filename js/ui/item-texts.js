// Texts about items and about the effects that items and traits share. An item is told apart by its id, its
// variation and the stats that it was found with, if any, such as { id: "rusty_knife", variation: 1 } or
// { id: "copper_ring", variation: 0, stat: "luck" }, which is also what the journal keeps: see toNote.

import { isUnpredictable } from "../core/item-use.js";
import { countVariants, hasText, listText, t } from "./i18n.js";

export const signed = (amount) =>
  `${amount > 0 ? "+" : ""}${amount < 0 ? "−" : ""}${Math.abs(amount)}`;

// The name of a resource or a stat.
export const resourceName = (id) => t(hasText(`stat.${id}`) ? `stat.${id}` : `resource.${id}`);

// Such as "+5 gold" or, for a range, "+30 to +40 health".
export function amountText(resource, amount) {
  const [min, max] = [amount].flat();
  const shown = max === undefined || max === min
    ? signed(min) : t("effect.range", { min: signed(min), max: signed(max) });
  return `${shown} ${resourceName(resource).toLowerCase()}`;
}

// What is told when an item is used, which is optional. `result` is its index in `usable`.
const useKey = (id, result) => `item.${id}.use.${result}`;
export const hasUseText = (id, result) => hasText(useKey(id, result));
export const pickUseText = (id, result, rng) => rng.int(0, countVariants(useKey(id, result)) - 1);
export const useText = (id, result, variant) => t(useKey(id, result), {}, variant);

const capitalize = (text) => text.charAt(0).toUpperCase() + text.slice(1);

// Such as "rusty knife +1", "copper ring of luck" or "ebony ring of luck and strength". The stat that an item
// lowers is not in its name, only in its details.
export function itemName({ id, variation, stat, otherStat }) {
  const raised = [stat, otherStat].filter(Boolean).map((name) => t(`stat.${name}`).toLowerCase());
  const name = stat ? t("item.with_stat", { item: t(`item.${id}`), stat: listText(raised) }) : t(`item.${id}`);
  return variation ? `${name} ${signed(variation)}` : name;
}

export const itemTitle = (item) => capitalize(itemName(item));

// How to tell each thing that only the use of an item can do.
const SPECIAL_TEXTS = {
  random_stats: ({ raise, lower }) => [
    raise && t("effect.random_stat", { amount: signed(raise) }),
    lower && t(raise ? "effect.other_random_stat" : "effect.random_stat", { amount: signed(-lower) }),
  ].filter(Boolean).join(", "),
  replaces_light: (id) => t("effect.replaces_light", { item: itemName({ id }) }),
  becomes: (id) => t("effect.becomes", { item: itemName({ id }) }),
  shows_chances: () => t("effect.shows_chances"),
};

// What an item does when it is used, such as "+30 to +40 health".
export const usableText = (item) => (isUnpredictable(item)
  ? t("effect.unknown")
  : Object.entries(item.usable).filter(([key]) => key !== "text")
    .map(([key, value]) => SPECIAL_TEXTS[key]?.(value) ?? amountText(key, value)).join(", "));

// What the effects of an item or a trait do, such as "+2 to strength rolls".
export function effectLines(effects = {}) {
  const lines = [];
  for (const [stat, amount] of Object.entries(effects.roll_bonus ?? {})) {
    lines.push(t("effect.roll_bonus", {
      amount: signed(amount), stat: t(`stat.${stat}`).toLowerCase(),
    }));
  }
  for (const [resource, amount] of Object.entries(effects.max_bonus ?? {})) {
    lines.push(t("effect.max_bonus", {
      amount: signed(amount), resource: resourceName(resource).toLowerCase(),
    }));
  }
  if (effects.light_radius) {
    lines.push(t("effect.light_radius", { amount: signed(effects.light_radius) }));
  }
  if (effects.min_light_radius) {
    lines.push(t("effect.min_light_radius", { n: effects.min_light_radius }));
  }
  if (effects.inventory_slots) {
    lines.push(t("effect.inventory_slots", { amount: signed(effects.inventory_slots) }));
  }
  if (effects.event_food_saving) {
    lines.push(t("effect.event_food_saving", { n: effects.event_food_saving }));
  }
  return lines;
}

function itemLines(item) {
  const { bonus, usesLeft, open_chance: openChance, found_tier_bonus: tierBonus, usable, effects } = item;
  const lines = [];
  if (usable && isUnpredictable(item)) lines.push(usableText(item));
  else if (usable) lines.push(t("effect.usable", { changes: usableText(item) }));
  if (bonus) lines.push(t("effect.bonus", { amount: signed(bonus) }));
  if (openChance) lines.push(t("effect.open_chance", { n: openChance }));
  if (tierBonus) lines.push(t("effect.found_tier_bonus"));
  lines.push(...effectLines(effects));
  if (Number.isFinite(usesLeft)) lines.push(t("effect.uses", { n: usesLeft }));
  else if (usable) lines.push(t("effect.single_use"));
  // With a single use left, it would be gone anyway.
  if (usable && item.spent_on_use && Number.isFinite(usesLeft) && usesLeft > 1) lines.push(t("effect.spent_on_use"));
  return lines;
}

// The categories of an item, such as "Tool". One without a text shows its id.
export const categoryText = ({ tags = [] }) => tags
  .map((tag) => (hasText(`category.${tag}`) ? t(`category.${tag}`) : tag)).join(", ");

// What the tooltip of an item says: { title, sprite, category, description, lines }.
export function itemDetails(item) {
  const key = `item.${item.id}.description`;
  return {
    title: itemTitle(item),
    sprite: item.sprite,
    category: categoryText(item),
    description: hasText(key) ? t(key) : "",
    lines: itemLines(item),
  };
}
