// Texts about events that both the game window and the story need. Each one may
// have several variants; the journal keeps the number of the one that was shown.

import { countVariants, t } from "./i18n.js";
import { itemName } from "./item-texts.js";

const textKey = (eventId) => `event.${eventId}.text`;
const labelKey = (eventId, optionId) => `event.${eventId}.${optionId}.label`;
const outcomeKey = (eventId, optionId, outcome) => `event.${eventId}.${optionId}.${outcome}`;

const pickVariant = (key, rng) => rng.int(0, Math.max(0, countVariants(key) - 1));

export const pickEventText = (eventId, rng) => pickVariant(textKey(eventId), rng);
export const pickLabel = (eventId, optionId, rng) => pickVariant(labelKey(eventId, optionId), rng);
export const pickOutcomeText = (eventId, optionId, outcome, rng) =>
  pickVariant(outcomeKey(eventId, optionId, outcome), rng);

// In all of them, {item} is the name of `item`, which is as toNote tells it, a list of them to
// choose from, such as "rusty knife / hatchet", or null.
const withItem = (item) => (item
  ? { item: [...new Set([item].flat().map(itemName))].join(" / ") } : {});

export const eventText = (eventId, variant, item) => t(textKey(eventId), withItem(item), variant);

// `offer` is { id, item, gold, variant }.
export function optionLabel(eventId, { id, item, gold, variant }) {
  return t(labelKey(eventId, id), { ...withItem(item), gold }, variant);
}

export const outcomeText = (eventId, optionId, outcome, variant, item) =>
  t(outcomeKey(eventId, optionId, outcome), withItem(item), variant);
