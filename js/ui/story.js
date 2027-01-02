// Turns the journal of an adventure into a text that reads like a story.

import { eventText, optionLabel, outcomeText } from "./event-texts.js";
import { t } from "./i18n.js";
import { itemName, resourceName, signed, useText } from "./item-texts.js";

const itemNames = (items) => (items.length > 0
  ? items.map(itemName).join(", ") : t("story.nothing"));

const changeLine = ({ resource, amount, total }) => t("story.change", {
  resource: resourceName(resource), amount: signed(amount), before: total - amount, after: total,
});

const resourceList = (values) => Object.entries(values)
  .map(([resource, value]) => `${t(`resource.${resource}`)}: ${value}`).join(" · ");

function eventLines(entry, number) {
  const { event, offers, chosen, outcome, changes, lostItem, foundItem, leftItems = [] } = entry;
  const lines = [
    `${t("story.event", { n: number, step: entry.step })}`,
    "",
    eventText(event, entry.textVariant, entry.item),
    "",
    t("story.options"),
    ...offers.map((offer) => `  - ${optionLabel(event, offer)}`),
    "",
    t("story.choice", { option: optionLabel(event, offers[chosen]) }),
  ];
  if (outcome !== "result") lines.push(t(`story.${outcome}`));
  lines.push("", outcomeText(
    event, offers[chosen].id, outcome, entry.outcomeVariant, offers[chosen].item,
  ));

  const consequences = changes.map(changeLine);
  if (lostItem) consequences.push(t("scene.lost_item", { item: itemName(lostItem) }));
  if (foundItem) consequences.push(t("scene.found_item", { item: itemName(foundItem) }));
  for (const item of leftItems) consequences.push(t("story.left_item", { item: itemName(item) }));
  if (consequences.length > 0) lines.push("", ...consequences.map((line) => `  ${line}`));
  return lines;
}

const WRITERS = {
  created: ({ name, gender, stats, traits, items, resources }) => [
    t("story.character"),
    "",
    `  ${t("story.name", { name: name || t("creator.default_name") })}`,
    `  ${t("story.gender", { gender: t(`gender.${gender}`) })}`,
    "",
    ...Object.entries(stats).map(([stat, value]) => `  ${t(`stat.${stat}`)}: ${value}`),
    "",
    ...traits.map((id) => `  ${t(`trait.${id}.name`)}: ${t(`trait.${id}.description`)}`),
    "",
    `  ${t("story.carries", { items: itemNames(items) })}`,
    `  ${resourceList(resources)}`,
  ],
  // The seed is only kept in developer mode.
  floor: ({ floor, seed }) => [t(seed ? "story.floor_seed" : "story.floor", { floor, seed })],
  food: ({ step, total }) => [t("story.food", { step, total })],
  hunger: ({ step, lastStep, amount, total }) => [
    t(step === lastStep ? "story.hunger_one" : "story.hunger", { step, last: lastStep }),
    `  ${changeLine({ resource: "health", amount, total })}`,
  ],
  // `textVariant` is null if that result has no text. Older adventures have neither `lostItem` nor what follows.
  item_used: ({ step, item, result, textVariant, changes, isSpent, lostItem, foundItem, newItem, showsChances }) => [
    t("story.item_used", { step, item: itemName(item) }),
    ...(textVariant === null ? [] : [useText(item.id, result, textVariant)]),
    ...[
      ...changes.map(changeLine),
      lostItem && t("scene.lost_item", { item: itemName(lostItem) }),
      foundItem && t("scene.new_light", { item: itemName(foundItem) }),
      showsChances && t("scene.shows_chances"),
      newItem && t("scene.becomes", { item: itemName(newItem) }),
      isSpent && !newItem && t("story.item_spent"),
    ].filter(Boolean).map((line) => `  ${line}`),
  ],
  items_left: ({ step, items }) => [
    t("story.items_left", { step }),
    ...items.map((item) => `  ${t("story.left_item", { item: itemName(item) })}`),
  ],
  exit: ({ step }) => [t("story.exit", { step })],
  death: ({ cause }) => [t(`death.${cause}`)],
};

export function writeStory(journal, character, date) {
  let events = 0;
  // Scenes are set apart; short notes in between follow each other.
  const chapters = [];
  let isNote = false;
  for (const entry of journal.entries) {
    const wasNote = isNote;
    isNote = !["created", "event"].includes(entry.type);
    const lines = entry.type === "event" ? eventLines(entry, ++events) : WRITERS[entry.type](entry);
    if (isNote && wasNote) chapters.push(`${chapters.pop()}\n\n${lines.join("\n")}`);
    else chapters.push(lines.join("\n"));
  }
  const { name, health, sanity, food, gold } = character;
  const title = name ? t("story.title_named", { name }) : t("story.title");
  const ending = [
    t(character.isDead ? "story.end" : "story.so_far"),
    "",
    `  ${t("story.summary", { steps: journal.steps, events })}`,
    `  ${resourceList({ health, sanity, food, gold })}`,
    `  ${t("story.carries", { items: itemNames(character.belongings) })}`,
  ].join("\n");
  return `${[`${title}\n${date}`, ...chapters, ending].join("\n\n* * *\n\n")}\n`;
}
