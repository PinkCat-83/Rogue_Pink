// The event tester: a page to see any event as the game shows it, with the chosen items. It is a tool
// to write events. It reads the files again each time, and it never touches the saved game.

import { BACKPACK_SLOT, Character, isJewel, LIGHT_SLOT } from "./core/character.js";
import {
  canHappen, drawOrder, offerOptions, PLACES, playableOptions, resolveOption, validateChains,
  validateEvent, validateKeys, validateLoot, validateRandomBonuses, validateTiers,
} from "./core/events.js";
import { validateUsable } from "./core/item-use.js";
import { Journal } from "./core/journal.js";
import { Rng } from "./core/rng.js";
import { create } from "./ui/dom.js";
import { preventDoubleClick } from "./ui/double-click.js";
import { playEvents } from "./ui/event-player.js";
import {
  addContentTexts, addInterfaceTexts, hasText, LANGUAGES, setLanguage, t, translatePage,
} from "./ui/i18n.js";
import { itemDetails, itemTitle, resourceName } from "./ui/item-texts.js";
import { SceneDialog } from "./ui/scene-dialog.js";
import { createIcon, DEFAULT_EVENT_SPRITE, loadSprites } from "./ui/sprites.js";
import { attachTooltip } from "./ui/tooltip.js";

// Its own place in the browser: the game never reads it.
const STORAGE_KEY = "pink-rogue-event-tester";
const EVENTS_DIR = "content/events/";
const ICON_SIZE = 32;
// Files whose name starts like this are drafts, which the game does not use.
const DRAFT_MARK = "_";
const RESOURCES = ["health", "sanity", "food", "gold"];

const $ = (id) => document.getElementById(id);
const scene = new SceneDialog($("scene"));

// Contents of the data files.
let data;
// Every event file, as { key, place, name, isDraft, event, problems }. `event` is null if the file cannot be read.
let files = [];
// Mistakes in the files of the items and the loots.
let otherProblems = [];
// The texts of all the files, to know whether something has changed.
let lastRead = null;
// What is chosen in the page: { language, event, items, itemStats, itemOtherStats, floor, resources, stats, ... }.
let choices;
// Changes to forget the event that is being shown.
let playNumber = 0;

// --- Files ----------------------------------------------------------------

async function readFile(path) {
  const response = await fetch(path, { cache: "no-store" });
  if (!response.ok) throw new Error(`File not found: ${path}`);
  return response.text();
}

// Returns { name, path, text, json, error } without failing, because one is often half written.
async function readJson(path) {
  let text = "";
  try {
    text = await readFile(path);
    return { path, text, json: JSON.parse(text) };
  } catch (error) {
    return { path, text, json: null, error: error.message };
  }
}

async function readNeeded(name, texts) {
  const { path, text, json, error } = await readJson(`content/${name}.json`);
  if (error) throw new Error(`${path}: ${error}`);
  texts.push(text);
  return json;
}

// Names in a folder, as the page that the local server makes to list it. Folders end in "/".
async function listFolder(path) {
  try {
    const page = new DOMParser().parseFromString(await readFile(path), "text/html");
    return [...page.querySelectorAll("a[href]")].map((link) => decodeURIComponent(link.getAttribute("href")));
  } catch {
    return [];
  }
}

// Returns [{ place, name }]. The folders also have the drafts and what is not in the index yet; a
// server that does not list them leaves only the index.
async function findEvents() {
  const folders = await listFolder(EVENTS_DIR);
  const places = PLACES.filter((place) => folders.includes(`${place}/`));
  const found = (await Promise.all(places.map(async (place) => (await listFolder(`${EVENTS_DIR}${place}/`))
    .filter((file) => /^[^/]+\.json$/.test(file)).map((file) => ({ place, name: file.slice(0, -5) }))))).flat();
  if (found.length > 0) return found;
  const { json } = await readJson(`${EVENTS_DIR}index.json`);
  return Object.entries(json ?? {}).flatMap(([place, names]) => names.map((name) => ({ place, name })));
}

const isEvent = (json) => Array.isArray(json?.options) && typeof json.id === "string";

// The checks of the game expect some order in the file, and a draft may have none.
function check(findProblems) {
  try {
    return findProblems();
  } catch (error) {
    return [error.message];
  }
}

// Reads everything again. Returns whether something has changed.
async function readFiles() {
  const texts = [];
  const names = [
    "settings/exploration", "settings/rules", "settings/character", "traits", "loot", "items/index",
    "interface", "event_tester",
  ];
  const [exploration, rules, character, traits, loot, itemIndex, interfaceTexts, testerTexts] =
    await Promise.all(names.map((name) => readNeeded(name, texts)));
  const itemFiles = await Promise.all(itemIndex.map((id) => readJson(`content/items/${id}.json`)));
  const eventFiles = await Promise.all((await findEvents()).map(async ({ place, name }) => (
    { place, name, ...await readJson(`${EVENTS_DIR}${place}/${encodeURIComponent(name)}.json`) })));
  // In a fixed order, because the files are not always read in the same one.
  const read = JSON.stringify([texts.sort(), ...[...itemFiles, ...eventFiles].map(({ path, text }) => [path, text])]);
  if (read === lastRead) return false;
  lastRead = read;

  const items = itemFiles.map(({ json }) => json).filter(Boolean);
  data = { exploration, rules, character, traits, loot, items };
  otherProblems = [
    ...itemFiles.filter(({ error }) => error).map(({ path, error }) => `${path}: ${error}`),
    ...check(() => [
      ...validateTiers(items, rules), ...validateUsable(items, character.stats),
      ...validateRandomBonuses(items, character.stats), ...validateKeys(items),
      ...validateLoot(loot, character.stats, items),
    ]),
  ];
  files = eventFiles.map(({ place, name, json, error }) => {
    const event = isEvent(json) ? { ...json, place } : null;
    return {
      key: `${place}/${name}`,
      place,
      name,
      isDraft: name.startsWith(DRAFT_MARK),
      event,
      problems: event ? check(() => validateEvent(event, character.stats, { items, loot }))
        : [error ?? "it needs an id and a list of options"],
    };
  }).sort((a, b) => a.isDraft - b.isDraft || a.name.localeCompare(b.name));
  addInterfaceTexts({ ...interfaceTexts, ...testerTexts });
  addContentTexts({ items, traits, events: [] });
  return true;
}

// Images are asked for every time, because replacing one changes no JSON.
const loadImages = () => loadSprites([
  DEFAULT_EVENT_SPRITE, "event", "tombstone",
  ...[...files.map(({ event }) => event), ...data.items].map((source) => source?.sprite).filter(Boolean),
]);

async function refresh() {
  const hasChanged = await readFiles();
  await loadImages();
  // Only then, so that nothing is replaced under the mouse without need.
  if (hasChanged) render();
}

// --- What is chosen -------------------------------------------------------

function defaultChoices() {
  const { stats, stat_points: points, starting_items: items } = data.character;
  return {
    language: "es",
    event: null,
    items: [...items],
    // The stat of each item that raises one drawn at random, by its id.
    itemStats: {},
    // The same for the second stat of the ones that change two.
    itemOtherStats: {},
    floor: 1,
    resources: Object.fromEntries(RESOURCES.map((resource) => [resource, data.character[resource]])),
    // The points of a new character, as even as possible.
    stats: Object.fromEntries(stats.map((stat, index) => [stat, Math.floor((points + stats.length - 1 - index) / stats.length)])),
    showsAll: false,
    showsRisk: true,
    roll: "random",
  };
}

function loadChoices() {
  const defaults = defaultChoices();
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? {};
  } catch {
    // Without storage, it starts as the first time.
  }
  choices = {
    ...defaults,
    ...saved,
    resources: { ...defaults.resources, ...saved.resources },
    stats: { ...defaults.stats, ...saved.stats },
  };
  if (!(choices.language in LANGUAGES)) choices.language = defaults.language;
}

function saveChoices() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(choices));
  } catch {
    // The tester works the same without it.
  }
}

const chosenFile = () => files.find(({ key }) => key === choices.event);

// The stats that an item can be found with. Most items have none.
const statsOf = ({ effects }) => effects?.random_roll_bonus?.stats ?? [];

function statOf(item) {
  const chosen = choices.itemStats[item.id];
  return statsOf(item).includes(chosen) ? chosen : statsOf(item)[0];
}

// The ones that can be its second stat, which is never the same as the first one.
const otherStatsOf = (item) => (item.effects?.random_roll_bonus?.other_amount === undefined
  ? [] : statsOf(item).filter((stat) => stat !== statOf(item)));

function otherStatOf(item) {
  const chosen = choices.itemOtherStats[item.id];
  return otherStatsOf(item).includes(chosen) ? chosen : otherStatsOf(item)[0];
}

const noteOf = (item) => ({ id: item.id, variation: 0, stat: statOf(item), otherStat: otherStatOf(item) });

// Chosen items, as in a saved game.
const chosenItems = (belongs) => choices.items.map(findItem).filter((item) => item && belongs(item))
  .map(noteOf);
const isLight = ({ slot }) => slot === LIGHT_SLOT;
const isBackpack = ({ slot }) => slot === BACKPACK_SLOT;

const makeCharacter = () => Character.unpack(data.character, data, {
  name: "",
  gender: "other",
  traits: [],
  stats: choices.stats,
  ...choices.resources,
  light: data.exploration.darkness_by_distance.length - 1,
  items: chosenItems(({ slot }) => !slot),
  lightSource: chosenItems(isLight)[0] ?? null,
  backpack: chosenItems(isBackpack)[0] ?? null,
  jewels: chosenItems(isJewel),
}, data.exploration.darkness_by_distance.length - 1);

const findItem = (id) => data.items.find((item) => item.id === id);

// Whether there is room for one more item, by the rules of the game.
const fits = (id) => makeCharacter().addItem(id);

// --- Page -----------------------------------------------------------------

function render() {
  setLanguage(choices.language);
  translatePage(false);
  document.title = t("tester.title");
  // Items and events may have been deleted.
  choices.items = choices.items.filter(findItem);
  if (!chosenFile()) choices.event = files[0]?.key ?? null;
  $("language").value = choices.language;
  $("all-options").checked = choices.showsAll;
  $("show-risk").checked = choices.showsRisk;
  $("roll").value = choices.roll;
  renderEvents();
  renderItems();
  renderNumbers();
  update();
}

function renderEvents() {
  const rows = PLACES.flatMap((place) => {
    const here = files.filter((file) => file.place === place);
    if (here.length === 0) return [];
    return [create("h2", { textContent: t(`tester.place.${place}`) }), ...here.map((file) => {
      const isBroken = file.problems.length > 0;
      const button = create("button", { type: "button", className: isBroken ? "broken" : "" },
        create("span", { textContent: file.name }));
      const marks = [file.isDraft && t("tester.draft"), isBroken && t("tester.broken")].filter(Boolean);
      if (marks.length > 0) button.append(create("em", { textContent: marks.join(", ") }));
      button.dataset.key = file.key;
      button.addEventListener("click", () => chooseEvent(file));
      return button;
    })];
  });
  $("events").replaceChildren(...rows);
  if (rows.length === 0) $("events").textContent = t("tester.no_events");
}

// The floor also moves to one where the event can appear.
function chooseEvent({ key, event }) {
  choices.event = key;
  if (Number.isInteger(event?.min_floor)) {
    choices.floor = Math.min(Math.max(choices.floor, event.min_floor), event.max_floor ?? Infinity);
    renderNumbers();
  }
  update();
}

// A list to choose a stat of an item, which is kept in `chosen` by the id of the item.
function makeStatList(label, chosen, id) {
  const list = create("select", { title: t(label) });
  list.setAttribute("aria-label", t(label));
  list.addEventListener("change", () => { chosen[id] = list.value; });
  return list;
}

function fillStatList(list, stats, value) {
  list.replaceChildren(...stats.map((stat) => new Option(resourceName(stat), stat)));
  list.value = value;
}

function renderItems() {
  const character = makeCharacter();
  const tile = (definition) => {
    const { id } = definition;
    let item = character.makeFound(noteOf(definition));
    const button = create("button", { type: "button" });
    if (item.sprite) button.append(createIcon(item.sprite, ICON_SIZE));
    const name = create("span", { textContent: itemTitle(item) });
    button.append(name);
    button.dataset.item = id;
    attachTooltip(button, () => itemDetails(item));
    button.addEventListener("click", () => {
      if (choices.items.includes(id)) choices.items = choices.items.filter((other) => other !== id);
      else if (fits(id)) choices.items.push(id);
      update();
    });
    if (statsOf(definition).length < 2) return button;
    // In the game they are drawn; here they are chosen, to try any of them.
    const lists = [makeStatList("tester.item_stat", choices.itemStats, id)];
    if (otherStatsOf(definition).length > 0) {
      const isLowered = definition.effects.random_roll_bonus.other_amount < 0;
      lists.push(makeStatList(
        isLowered ? "tester.item_lowered_stat" : "tester.item_other_stat", choices.itemOtherStats, id,
      ));
    }
    const fill = () => {
      fillStatList(lists[0], statsOf(definition), statOf(definition));
      // Without the one that is chosen in the first list.
      if (lists[1]) fillStatList(lists[1], otherStatsOf(definition), otherStatOf(definition));
    };
    fill();
    for (const list of lists) {
      list.addEventListener("change", () => {
        fill();
        item = character.makeFound(noteOf(definition));
        name.textContent = itemTitle(item);
        update();
      });
    }
    return create("div", { className: "with-stat" }, button, ...lists);
  };
  $("items").replaceChildren(...data.items.filter(({ slot }) => !slot).map(tile));
  for (const [id, belongs] of [["backpacks", isBackpack], ["lights", isLight], ["jewels", isJewel]]) {
    const items = data.items.filter(belongs);
    $(id).replaceChildren(...items.map(tile));
    $(`${id}-title`).hidden = items.length === 0;
  }
}

function renderNumbers() {
  const field = (label, value, min, max, onChange) => {
    const input = create("input", { type: "number", min, value });
    if (max !== undefined) input.max = max;
    input.addEventListener("input", () => {
      if (!Number.isInteger(input.valueAsNumber) || !input.validity.valid) return;
      onChange(input.valueAsNumber);
      update();
    });
    // What cannot be used goes back to the last value that could.
    input.addEventListener("change", renderNumbers);
    return create("label", {}, label, input);
  };
  const { highest } = makeCharacter();
  $("numbers").replaceChildren(
    field(t("resource.floor"), choices.floor, 1, data.rules.last_floor, (value) => { choices.floor = value; }),
    ...RESOURCES.map((name) => field(resourceName(name), choices.resources[name], name === "health" ? 1 : 0,
      highest[name], (value) => { choices.resources[name] = value; })),
    ...data.character.stats.map((name) => field(resourceName(name), choices.stats[name], 0, undefined,
      (value) => { choices.stats[name] = value; })),
  );
}

// Everything that depends on what is chosen. It keeps the buttons, and so the focus.
function update() {
  saveChoices();
  const character = makeCharacter();
  for (const button of document.querySelectorAll("#events button")) {
    button.setAttribute("aria-pressed", button.dataset.key === choices.event);
  }
  for (const button of document.querySelectorAll("[data-item]")) {
    const { item } = button.dataset;
    const isCarried = choices.items.includes(item);
    button.setAttribute("aria-pressed", isCarried);
    button.setAttribute("aria-disabled", !isCarried && !fits(item));
  }
  $("items-title").textContent = t("tester.items", { n: character.items.length, max: character.inventorySlots });
  const file = chosenFile();
  $("event-name").textContent = file?.name ?? "";
  $("event-about").textContent = file ? aboutEvent(file) : "";
  $("play-event").disabled = !file?.event || !canHappen(file.event, character);
  showWarnings(file, character);
}

function aboutEvent({ place, event, isDraft }) {
  const { min_floor: min, max_floor: max } = event ?? {};
  return [
    t(`tester.place.${place}`),
    min !== undefined && (max === undefined ? t("tester.floors_from", { min }) : t("tester.floors", { min, max })),
    isDraft && t("tester.draft"),
  ].filter(Boolean).join(" · ");
}

// `failure` is the mistake that has just stopped the event, if any.
function showWarnings(file, character, failure = null) {
  const list = (title, problems) => create("div", { className: "bad" }, title,
    create("ul", {}, ...problems.map((problem) => create("li", { textContent: problem }))));
  const warnings = [];
  if (failure) warnings.push(create("div", { className: "bad", textContent: t("tester.failed", { error: failure }) }));
  if (file) {
    const problems = [...file.problems, ...chainProblems(file)];
    if (problems.length > 0) warnings.push(list(t("tester.problems"), problems));
  }
  if (file?.event) {
    const { event } = file;
    if (!canHappen(event, character)) {
      const key = `category.${event.picks_item}`;
      warnings.push(create("div", { textContent: event.picks_item === "any" ? t("tester.needs_any")
        : t("tester.needs_item", { category: hasText(key) ? t(key) : event.picks_item }) }));
    }
    const unfinished = unfinishedOptions(event);
    if (unfinished.length > 0) {
      warnings.push(create("div", { textContent: t("tester.unfinished", { list: unfinished.join(", ") }) }));
    }
  }
  if (otherProblems.length > 0) warnings.push(list(t("tester.other_problems"), otherProblems));
  $("warnings").replaceChildren(...warnings);
}

function unfinishedOptions(event) {
  return check(() => {
    const written = new Set(playableOptions(event).map(({ id }) => id));
    return event.options.flatMap((option) => [option, ...(option.with_item ?? [])])
      .map(({ id }) => id).filter((id) => !written.has(id));
  });
}

// --- Events ---------------------------------------------------------------

// The events that can be started, with the chosen one first. A draft can have the same id as an event
// of the game, and then only one of them can be used.
function eventsWith(file) {
  const events = [file, ...files].map(({ event }) => event).filter(Boolean);
  return events.filter((event, index) => events.findIndex(({ id }) => id === event.id) === index);
}

const chainProblems = (file) => (file.event && file.problems.length === 0
  ? check(() => validateChains(eventsWith(file).filter((event) => event === file.event
    || files.some((other) => other.event === event && other.problems.length === 0))))
    .filter((problem) => problem.startsWith(`${file.event.id}:`)) : []);

// Every option that could be offered with what is carried, instead of drawing some of them.
const offerAll = (event, ...others) =>
  event.options.flatMap((option) => offerOptions({ ...event, options: [option] }, ...others));

// Resolves an option without luck. The risk that is shown is still the real one.
const resolveAs = (outcome) => (choice, character, rules, rng, eventItem) =>
  resolveOption(choice, character, rules, rng, eventItem, () => outcome === "success");

async function play() {
  const number = ++playNumber;
  await refresh();
  const file = chosenFile();
  const character = makeCharacter();
  if (number !== playNumber || !file?.event || !canHappen(file.event, character)) return;
  const events = eventsWith(file);
  addContentTexts({ items: [], traits: [], events });
  const nothing = () => {};
  let failure = null;
  try {
    const rng = new Rng(Math.random());
    // As when the game picks an event: without it, the same options would always be offered.
    const death = await playEvents(drawOrder(file.event, rng), {
      scene,
      data: { ...data, events },
      character,
      rng,
      journal: new Journal(data.rules.journal_food_every),
      floorNumber: choices.floor,
      showsRisk: choices.showsRisk,
      onChange: nothing,
      onItemUsed: nothing,
      onEventStarted: nothing,
      onEventRemoved: nothing,
      ...(choices.showsAll && { offer: offerAll }),
      ...(choices.roll !== "random" && { resolve: resolveAs(choices.roll) }),
    });
    if (death) {
      await scene.ask({ sprite: "tombstone", text: t(`death.${death}`), choices: [{ label: t("tester.exit") }] });
    }
  } catch (error) {
    console.error(error);
    failure = error.message;
  }
  stop();
  if (failure) showWarnings(file, makeCharacter(), failure);
}

// Closes the window, even in the middle of an event: whatever it was waiting for never comes.
function stop() {
  playNumber++;
  if ($("scene").open) scene.close();
  $("play-event").focus();
}

// The buttons that are over the window of the event. They have to be inside it to be usable.
function buildBar() {
  const button = (key, onClick) => {
    const element = create("button", { type: "button" });
    element.dataset.i18n = key;
    element.addEventListener("click", onClick);
    return element;
  };
  $("scene").append(create("div", { className: "tester-bar" },
    button("tester.again", play), button("tester.exit", stop)));
  $("scene").addEventListener("keydown", (event) => {
    if (event.key === "Escape") stop();
  });
}

function bindControls() {
  $("play-event").addEventListener("click", play);
  $("language").addEventListener("change", () => {
    choices.language = $("language").value;
    render();
  });
  $("all-options").addEventListener("change", () => {
    choices.showsAll = $("all-options").checked;
    saveChoices();
  });
  $("show-risk").addEventListener("change", () => {
    choices.showsRisk = $("show-risk").checked;
    saveChoices();
  });
  $("roll").addEventListener("change", () => {
    choices.roll = $("roll").value;
    saveChoices();
  });
  $("no-items").addEventListener("click", () => {
    choices.items = [];
    update();
  });
  $("starting-items").addEventListener("click", () => {
    choices.items = data.character.starting_items.filter(findItem);
    update();
  });
  // Back from the editor, what was changed there is already here.
  addEventListener("focus", () => {
    if (!$("scene").open) refresh().catch(console.error);
  });
}

async function start() {
  preventDoubleClick();
  $("language").replaceChildren(...Object.entries(LANGUAGES).map(([code, name]) => new Option(name, code)));
  buildBar();
  await readFiles();
  await loadImages();
  loadChoices();
  render();
  bindControls();
  $("loading").hidden = true;
  $("tester").hidden = false;
}

start().catch((error) => {
  console.error(error);
  $("loading").textContent = `No se han podido cargar los datos. / The data could not be loaded. (${error.message})`;
});
