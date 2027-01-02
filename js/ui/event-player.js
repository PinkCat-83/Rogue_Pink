// Plays the events in the window of a scene: asks, applies what is chosen and tells it. Both the game
// and the event tester use it, so an event looks and works the same in the two of them.
//
// `game` is what the events act on:
// - scene, data, character, rng, floorNumber
// - showsRisk: whether the risk of each option is told. A character that sees the chances gets them instead
// - journal: where everything is written down
// - onChange(): called when the character has changed
// - onItemUsed(summary): called when an item is used; `summary` is a function that writes what it did
// - onEventStarted(event) and onEventRemoved(): what happens to the event on the map
// - offer and resolve: optional, instead of the usual `offerOptions` and `resolveOption`

import { BACKPACK_SLOT, LIGHT_SLOT, toNote } from "../core/character.js";
import {
  offerOptions, pickEventItem, resolveOption, shuffleOffers, startEvent, takesAnyItem,
} from "../core/events.js";
import { isUseful, useItem } from "../core/item-use.js";
import {
  eventText, optionLabel, outcomeText, pickEventText, pickLabel, pickOutcomeText,
} from "./event-texts.js";
import { t } from "./i18n.js";
import {
  amountText, hasUseText, itemDetails, itemName, itemTitle, pickUseText, usableText, useText,
} from "./item-texts.js";
import { eventPicture } from "./sprites.js";

// What is asked when something is found for a place that only has room for one.
const SINGLE_PLACE_QUESTIONS = { [LIGHT_SLOT]: "scene.one_light", [BACKPACK_SLOT]: "scene.one_backpack" };

const changeNotes = (changes) => changes.map(({ resource, amount }) => ({
  text: amountText(resource, amount), good: amount > 0,
}));

// What else the use of an item has done, besides the changes.
const useNotes = ({ lostItem, foundItem, newItem, showsChances }) => [
  newItem && { text: t("scene.becomes", { item: itemName(newItem) }), good: true },
  lostItem && { text: t("scene.lost_item", { item: itemName(lostItem) }), good: false },
  foundItem && { text: t("scene.new_light", { item: itemName(foundItem) }), good: true },
  showsChances && { text: t("scene.shows_chances"), good: true },
].filter(Boolean);

const uncapitalize = (text) => text.charAt(0).toLowerCase() + text.slice(1);

// Uses an item, writes it down and tells it. Returns { isSpent, hasText, scene, unplacedItem }:
// whether the item is gone, whether it has its own text for this, what a window has to show to tell it, and
// what the item has turned into if there is no room for it, or null.
export function applyItem(item, game) {
  const { character, rng, journal } = game;
  const note = toNote(item);
  const { result, changes, isSpent, lostItem, foundItem, newItem, hasRoom, showsChances } =
    useItem(item, character, rng);
  const textVariant = hasUseText(item.id, result) ? pickUseText(item.id, result, rng) : null;
  const others = {
    lostItem: lostItem && toNote(lostItem), foundItem, newItem: newItem && toNote(newItem), showsChances,
  };
  journal.add("item_used", { item: note, result, textVariant, changes, isSpent, ...others });
  game.onChange();
  const summary = () => t("explore.item_used", {
    item: itemName(note),
    changes: [...changeNotes(changes), ...useNotes(others)].map(({ text }) => uncapitalize(text)).join(", ")
      || t("explore.no_changes"),
  });
  game.onItemUsed(summary);
  const told = textVariant === null
    ? { text: summary(), notes: [] }
    : { text: useText(item.id, result, textVariant), notes: [...changeNotes(changes), ...useNotes(others)] };
  return {
    isSpent, hasText: textVariant !== null, scene: { sprite: item.sprite, ...told },
    unplacedItem: hasRoom ? null : newItem,
  };
}

// Details of the item that an option uses, if there is only one, or, if its label names it, of the
// one of the event.
function choiceDetails(uses, eventItem, label) {
  if (uses.length > 1) return null;
  if (uses[0].item) return itemDetails(uses[0].item);
  return eventItem && label.includes(itemName(eventItem)) ? itemDetails(eventItem) : null;
}

// Details of the items at stake: the one the event is about or, without it, those that can be used.
function itemsAtStake(eventItem, uses) {
  const items = eventItem ? [eventItem] : uses.map(({ item }) => item).filter(Boolean);
  return [...new Set(items)].map(itemDetails);
}

// The risk of an option, as a range when it depends on the item: "Risky – Favorable" or, if the character
// sees the real chances, "40% – 70%".
function riskHint(uses, { data, character, showsRisk }) {
  if (!showsRisk) return null;
  if (character.seesChances) {
    const chances = uses.map(({ chance }) => chance).filter((chance) => chance !== null)
      .map((chance) => Math.round(chance * 100)).sort((a, b) => a - b);
    return [...new Set([chances.at(0), chances.at(-1)])].filter((n) => n !== undefined)
      .map((n) => t("risk.chance", { n })).join(" – ");
  }
  // From the highest risk to the lowest.
  const risks = data.rules.risk_levels.map(({ id }) => id).reverse()
    .filter((id) => uses.some(({ risk }) => risk === id));
  return [...new Set([risks.at(0), risks.at(-1)])].filter(Boolean).map((id) => t(`risk.${id}`)).join(" – ");
}

// Asks which item to use when several fit or, if any does, always: with a single one, the player would not
// know which it is. Returns { item, risk }, or null to choose another option.
async function askForUse(sprite, { option, uses }, game) {
  const isAny = takesAnyItem(option);
  if (uses.length === 1 && !isAny) return uses[0];
  const choices = uses.map((use) => ({
    label: itemTitle(use.item),
    hint: [riskHint([use], game), Number.isFinite(use.item.usesLeft) && t("effect.uses", { n: use.item.usesLeft })]
      .filter(Boolean).join(" · "),
    details: itemDetails(use.item),
  }));
  return uses[await game.scene.ask({
    sprite, text: t(isAny ? "scene.pick_any_item" : "scene.pick_item"), items: itemsAtStake(null, uses),
    choices: [...choices, { label: t("scene.pick_back") }],
  })] ?? null;
}

// Plays an event and, one after another, the ones that its outcomes start. The window stays open.
// Returns what killed the character, "event" or "item", or null if it survived.
export async function playEvents(event, game) {
  let next = event;
  while (next) {
    const { death, startedId } = await playSingleEvent(next, game);
    if (death) return death;
    next = startedId && startEvent(game.data.events, startedId, game.character, game.rng);
    if (next) game.onEventStarted(next);
  }
  return null;
}

// Shows an event, applies what the player chooses and tells what happened.
// Returns { death, startedId }: what killed the character, or null, and the id of the event that
// comes next, or null.
async function playSingleEvent(event, game) {
  const { scene, data, character, rng, floorNumber, offer = offerOptions, resolve = resolveOption } = game;
  const offers = shuffleOffers(offer(event, floorNumber, character, data.rules), rng);
  const picture = eventPicture(event.sprite);
  // Every text of the event can name this item.
  const eventItem = pickEventItem(event, character, rng);
  const itemNote = eventItem && toNote(eventItem);
  // Only ids and numbers, which is what the journal keeps.
  const listed = offers.map(({ option, uses }) => {
    const items = uses.map(({ item }) => item).filter(Boolean).map(toNote);
    return {
      id: option.id, item: items.length > 1 ? items : items[0] ?? itemNote, gold: option.requires?.gold,
      variant: pickLabel(event.id, option.id, rng),
    };
  });
  const textVariant = pickEventText(event.id, rng);
  let chosen;
  let use = null;
  while (!use) {
    chosen = await scene.ask({
      sprite: picture,
      text: eventText(event.id, textVariant, itemNote),
      // One for each option, even if several fit, so there is only one of each category. When any item
      // fits, none stands for the rest.
      items: itemsAtStake(eventItem, offers.filter(({ option }) => !takesAnyItem(option)).map(({ uses }) => uses[0])),
      choices: listed.map((shown, index) => ({
        label: optionLabel(event.id, shown),
        hint: riskHint(offers[index].uses, game),
        details: takesAnyItem(offers[index].option) ? null : choiceDetails(offers[index].uses, eventItem, optionLabel(event.id, shown)),
      })),
    });
    use = await askForUse(picture, offers[chosen], game);
  }
  const { item } = use;
  // From now on, only the item that is used is named.
  if (item) listed[chosen].item = toNote(item);
  // Read before the item is worn out or lost.
  const items = itemsAtStake(eventItem, [use]);
  const { outcome, changes, lostItem, foundItem, hasRoom, removesEvent, startedId } =
    resolve({ option: offers[chosen].option, item }, character, data.rules, rng, eventItem);
  if (removesEvent) game.onEventRemoved();
  const { id: optionId, item: namedItem } = listed[chosen];
  const outcomeVariant = pickOutcomeText(event.id, optionId, outcome, rng);
  const entry = game.journal.add("event", {
    event: event.id, item: itemNote, textVariant, offers: listed, chosen, outcome, outcomeVariant, changes,
    lostItem: lostItem && toNote(lostItem), foundItem,
  });
  game.onChange();
  const notes = changeNotes(changes);
  if (lostItem) {
    notes.push({ text: t("scene.lost_item", { item: itemName(lostItem) }), good: false });
  }
  if (foundItem) {
    const details = itemDetails(character.makeFound(foundItem));
    notes.push({
      text: t("scene.found_item", { item: itemName(foundItem) }),
      good: true,
      sprite: details.sprite,
      details,
    });
  }
  await scene.ask({
    sprite: picture,
    text: outcomeText(event.id, optionId, outcome, outcomeVariant, namedItem),
    items,
    notes,
    choices: [{ label: t("scene.continue") }],
  });
  if (character.isDead) return { death: "event", startedId: null };
  if (!hasRoom) {
    const newItem = character.makeFound(foundItem);
    entry.leftItems = await makeRoom(picture, newItem, game);
    // One of the items used to make room may have been deadly.
    if (character.isDead) return { death: "item", startedId: null };
  }
  // The backpack may have been lost, or changed for a smaller one.
  const extraItems = await leaveExtraItems(picture, game);
  if (extraItems.length > 0) entry.leftItems = [...(entry.leftItems ?? []), ...extraItems];
  if (character.isDead) return { death: "item", startedId: null };
  return { death: null, startedId };
}

// Asks what to do when a new item, already made, does not fit: to leave something behind or to use an item,
// which makes room if that spends it. Asks again until the new item has a place or is gone.
// Returns the items left behind, as toNote tells them.
async function makeRoom(sprite, newItem, game) {
  const { scene, character } = game;
  const leftItems = [];
  while (!character.placeItem(newItem)) {
    const { item, isUse } = await askForRoom(sprite, newItem, game);
    if (isUse) {
      const { isSpent, scene: told, unplacedItem } = applyItem(item, game);
      const isPlaced = item !== newItem && !character.isDead && character.placeItem(newItem);
      if (isPlaced) {
        told.notes.push({ text: t("scene.item_fits", { item: itemName(newItem) }), good: true });
        game.onChange();
      }
      await scene.ask({ ...told, choices: [{ label: t("scene.continue") }] });
      // What was used may have turned into something that does not fit either.
      if (unplacedItem && !character.isDead) leftItems.push(...await makeRoom(sprite, unplacedItem, game));
      if (isPlaced || character.isDead || (item === newItem && isSpent)) return leftItems;
    } else {
      leftItems.push(toNote(item));
      if (item === newItem) return leftItems;
      character.removeItem(item);
    }
  }
  game.onChange();
  return leftItems;
}

// Asks what to leave or to use, again and again, while the character carries more items than fit. Before that,
// it makes room for `unplacedItem`, if there is one: see applyItem. Returns the ones left behind, as
// toNote tells them. The window stays open.
export async function leaveExtraItems(sprite, game, unplacedItem = null) {
  const { scene, character } = game;
  const leftItems = unplacedItem ? await makeRoom(sprite, unplacedItem, game) : [];
  while (character.extraItems > 0 && !character.isDead) {
    const { item, isUse } = await askForRoom(sprite, null, game);
    if (isUse) {
      const { scene: told, unplacedItem: unplaced } = applyItem(item, game);
      await scene.ask({ ...told, choices: [{ label: t("scene.continue") }] });
      if (unplaced && !character.isDead) leftItems.push(...await makeRoom(sprite, unplaced, game));
    } else {
      leftItems.push(toNote(item));
      character.removeItem(item);
      game.onChange();
    }
  }
  return leftItems;
}

// The question of askForRoom. Without `newItem`, it is about the items that no longer fit.
function roomQuestion(newItem, canUse, character) {
  if (!newItem) return t(canUse ? "scene.too_many_use" : "scene.too_many", { n: character.extraItems });
  const question = SINGLE_PLACE_QUESTIONS[newItem.slot] ?? "scene.no_room";
  return t(canUse ? "scene.no_room_use" : question, { item: itemName(newItem) });
}

// `newItem` is the one that was found, or null if what does not fit is already carried.
// Returns { item, isUse }: the item that the player chooses and whether it is to use it.
async function askForRoom(sprite, newItem, { scene, character }) {
  const found = [newItem].filter(Boolean);
  const carried = newItem ? character.rivalsOf(newItem.id) : character.items;
  const hintOf = (item, ...others) =>
    [item === newItem && t("scene.new_item"), ...others].filter(Boolean).join(" · ");
  // Told before choosing, because there is no going back to the other backpack.
  const swapHint = (item) => {
    const extra = newItem?.slot && item !== newItem ? character.extraItemsAfterSwap(item, newItem) : 0;
    return extra > 0 && t("scene.will_not_fit", { n: extra });
  };
  const uses = [...found, ...carried].filter(({ usable }) => usable).map((item) => {
    const isWorthIt = isUseful(item, character);
    return {
      item,
      isUse: true,
      className: "use",
      label: t("scene.use_item", { item: itemName(item) }),
      hint: hintOf(item, isWorthIt ? usableText(item) : t("scene.useless")),
      details: itemDetails(item),
      disabled: !isWorthIt,
    };
  });
  const leaves = [...found, ...carried].map((item) => ({
    item,
    isUse: false,
    label: t("scene.leave_item", { item: itemName(item) }),
    hint: hintOf(item, swapHint(item)),
    details: itemDetails(item),
  }));
  if (uses.length > 0) {
    uses[0].heading = t("scene.use_heading");
    leaves[0].heading = t("scene.leave_heading");
  }
  const choices = [...uses, ...leaves];
  const text = roomQuestion(newItem, uses.length > 0, character);
  return choices[await scene.ask({ sprite, text, items: found.map(itemDetails), choices })];
}
