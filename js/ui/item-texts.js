// Texts about items and about the effects that items and traits share. An item is told apart by its id and its variation, such as
// { id: "rusty_knife", variation: 1 }, which is also what the journal keeps.

import { isUnpredictable } from "../core/item-use.js";
import { countVariants, hasText, t } from "./i18n.js";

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

export const itemName = ({ id, variation }) =>
  (variation ? `${t(`item.${id}`)} ${signed(variation)}` : t(`item.${id}`));

export const itemTitle = (item) => capitalize(itemName(item));

// What an item does when it is used, such as "+30 to +40 health".
export const usableText = (item) => (isUnpredictable(item)
  ? t("effect.unknown")
  : Object.entries(item.usable).filter(([key]) => key !== "text")
    .map((change) => amountText(...change)).join(", "));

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
  const { bonus, usesLeft, usable, effects } = item;
  const lines = [];
  if (usable && isUnpredictable(item)) lines.push(usableText(item));
  else if (usable) lines.push(t("effect.usable", { changes: usableText(item) }));
  if (bonus) lines.push(t("effect.bonus", { amount: signed(bonus) }));
  lines.push(...effectLines(effects));
  if (Number.isFinite(usesLeft)) lines.push(t("effect.uses", { n: usesLeft }));
  else if (usable) lines.push(t("effect.single_use"));
  return lines;
}

// What the tooltip of an item says: { title, sprite, description, lines }.
export function itemDetails(item) {
  const key = `item.${item.id}.description`;
  return {
    title: itemTitle(item),
    sprite: item.sprite,
    description: hasText(key) ? t(key) : "",
    lines: itemLines(item),
  };
}
