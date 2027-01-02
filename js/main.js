// Connects the generator (js/core) with the page (js/ui).

import { generateFloor, PHASES } from "./core/map-generator.js";
import { Character, toNote } from "./core/character.js";
import {
  canHappen, drawOrder, NO_ICON, pickEvent, returnEvent, validateChains, validateEvent, validateKeys,
  validateLoot, validateRandomBonuses, validateTiers,
} from "./core/events.js";
import { Exploration } from "./core/exploration.js";
import { DIRECTIONS } from "./core/grid.js";
import { isUseful, validateUsable } from "./core/item-use.js";
import { validateFloorConfig } from "./core/floor-config.js";
import { Journal } from "./core/journal.js";
import { Rng } from "./core/rng.js";
import { packGame, unpackGame } from "./core/saved-game.js";
import { CharacterCreator } from "./ui/character-creator.js";
import { renderResources, renderSheet } from "./ui/character-sheet.js";
import {
  CHARACTER, drawCharacter, FIRST_VIEW, paintCharacter, PLAYER_CHARACTER, viewSprites,
} from "./ui/character-views.js";
import { preventDoubleClick } from "./ui/double-click.js";
import { applyItem, leaveExtraItems, playEvents } from "./ui/event-player.js";
import { forgetStoredGame, readStoredGame, storeGame } from "./ui/game-storage.js";
import {
  addContentTexts, addInterfaceTexts, LANGUAGES, setLanguage, t, translatePage,
} from "./ui/i18n.js";
import { itemName } from "./ui/item-texts.js";
import { MapView } from "./ui/map-view.js";
import { DEFAULT_VOLUME, Music } from "./ui/music.js";
import { SceneDialog } from "./ui/scene-dialog.js";
import { SettingsPanel } from "./ui/settings-panel.js";
import { DEFAULT_EVENT_SPRITE, drawSprite, GAME_SPRITES, loadSprites } from "./ui/sprites.js";
import { StoryDialog } from "./ui/story-dialog.js";
import { writeStory } from "./ui/story.js";
import { tileImages, tilesOfFloor } from "./ui/tiles.js";
import { TitleScreen } from "./ui/title-screen.js";

const STEPS_PER_SECOND = { slow: 4, normal: 12, fast: 40 };
const MOVE_KEYS = {
  ArrowUp: "up", ArrowLeft: "left", ArrowDown: "down", ArrowRight: "right",
  KeyW: "up", KeyA: "left", KeyS: "down", KeyD: "right",
};
// A phone or a tablet, or a window as narrow as one: the player taps instead of clicking, and the
// tiles where the character can walk are lit up.
const touchLayout = matchMedia("(hover: none), (max-width: 820px)");
// Pause between the steps of a walk to a clicked tile.
const AUTO_STEP_MS = 130;
const STORAGE_KEY = "pink-rogue-map-generator";

const $ = (id) => document.getElementById(id);
const view = new MapView($("map"));
const settings = new SettingsPanel($("fields"), $("errors"));
const scene = new SceneDialog($("scene"));
const storyDialog = new StoryDialog($("story"));
const titleScreen = new TitleScreen($("title-picture"));
const music = new Music();
const languageSelects = document.querySelectorAll(".language");

// Developer mode has the map generator; without it, the page is the game that players see.
// It is opened with "?dev" or "#dev" at the end of the address: only the second one
// reaches the page when the game is published as a Claude artifact.
const wantsDevMode = () =>
  new URLSearchParams(location.search).has("dev") || location.hash === "#dev";
let isDevMode = wantsDevMode();
document.body.classList.toggle("dev", isDevMode);

let baseConfig;
let config;
let floor;
let current = 0;
let playing = false;
let lastFrame = 0;
let pendingSteps = 0;
// Contents of the data files used while playing.
let data;
let creator;
// In play mode, every finished map is explored right away.
let playMode = false;
let isExploring = false;
// Kept when leaving play mode, so the player can come back to the same point.
let character = null;
// Colors chosen for the character: { eyes, face, clothes, details }.
let colors = null;
let exploration = null;
let journal = null;
let rng = null;
let timesSeen = null;
// How to move, for the kind of screen in use.
const helpMessage = () => t(touchLayout.matches ? "explore.help_touch" : "explore.help");
// Writes the message under the map, in the current language.
let exploreMessage = helpMessage;
// Changes to stop a walk to a clicked tile that is still going on.
let walkNumber = 0;

const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

// --- Remembered between visits, only in this browser ----------------------

function loadSaved() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? {};
  } catch {
    return {};
  }
}

function save() {
  try {
    const language = languageSelects[0].value;
    const { isMuted, volume } = music;
    const showsRisk = $("show-risk").checked;
    // A player only chooses the language, the music and whether the risk is shown; the rest
    // belongs to developer mode.
    localStorage.setItem(STORAGE_KEY, JSON.stringify(isDevMode ? {
      language,
      isMuted,
      volume,
      showsRisk,
      speed: $("speed").value,
      showPath: view.showPath,
      seed: floor?.seed,
      config,
    } : { ...loadSaved(), language, isMuted, volume, showsRisk }));
  } catch {
    // Storage can be blocked; the generator works the same without it.
  }
}

// --- Generation -----------------------------------------------------------

const randomSeed = () => Math.random().toString(36).slice(2, 8);

// Makes a floor without showing it. Returns false when the settings allow none.
function buildFloor(seed) {
  const next = generateFloor(config, seed);
  if (!next) {
    settings.showErrors([t("error.impossible")]);
    $("settings").open = true;
    $("title-status").textContent = t("error.impossible");
    return false;
  }
  stopExploring();
  // With its settings, a saved game can make the same floor again.
  showFloor({ ...next, config });
  save();
  return true;
}

function showFloor(next) {
  floor = next;
  $("seed").value = floor.seed;
  $("progress").max = floor.steps.length;
  view.tiles = tilesOfFloor(data.floorTiles, config.floor);
  view.setFloor(floor);
}

// Makes a floor and plays how it was generated.
function generate(seed) {
  if (!buildFloor(seed)) return;
  const skipAnimation = reducedMotion();
  goTo(skipAnimation ? floor.steps.length : 1);
  setPlaying(!skipAnimation);
  if (skipAnimation && playMode) startExploring();
}

// Uses the settings as they are written in the form right now.
function generateFromForm(seed) {
  const next = settings.readValid();
  if (!next) {
    $("settings").open = true;
    return;
  }
  config = next;
  generate(seed);
}

// --- Playback -------------------------------------------------------------

function goTo(step) {
  current = Math.max(1, Math.min(floor.steps.length, step));
  view.show(current);
  renderStatus();
}

function setPlaying(value) {
  if (value && !playing) {
    lastFrame = performance.now();
    pendingSteps = 0;
    requestAnimationFrame(tick);
  }
  playing = value;
  $("play").dataset.playing = value;
  $("play-label").textContent = t(value ? "player.pause" : "player.play");
}

function tick(now) {
  if (!playing) return;
  // Capped, so a tab that was in the background does not jump ahead.
  pendingSteps += (Math.min(now - lastFrame, 250) / 1000) * STEPS_PER_SECOND[$("speed").value];
  lastFrame = now;
  if (pendingSteps >= 1) {
    goTo(current + Math.floor(pendingSteps));
    pendingSteps %= 1;
  }
  if (current < floor.steps.length) {
    requestAnimationFrame(tick);
    return;
  }
  setPlaying(false);
  if (playMode) startExploring();
}

function togglePlay() {
  if (!playing && current >= floor.steps.length) goTo(1);
  setPlaying(!playing);
}

function jump(step) {
  setPlaying(false);
  goTo(step);
}

// --- Play mode ------------------------------------------------------------

async function play() {
  playMode = true;
  if (!character && !(await createCharacter())) {
    playMode = false;
    // The generator has no music.
    if (isDevMode) music.stop();
    return;
  }
  startExploring();
}

// Opens the creation screen. Returns false, changing nothing, if it is cancelled.
async function createCharacter() {
  setPlaying(false);
  music.play("title");
  const accepted = await creator.open();
  return accepted !== null && beginAdventure(accepted);
}

const baseLightRadius = () => data.exploration.darkness_by_distance.length - 1;

// Starts from the beginning with a character, as the creation screen gives it. Returns whether
// there is a floor for it.
function beginAdventure(accepted) {
  // The colors are only for the map: neither the rules nor the story know about them.
  const { colors: chosenColors, ...creation } = accepted;
  // Players get a new map for every game; developers go on with the one they are looking at.
  if (!isDevMode || config.floor !== baseConfig.floor) {
    setFloorNumber(baseConfig.floor);
    if (!buildFloor(randomSeed())) return false;
  }
  colors = chosenColors;
  paintCharacter(PLAYER_CHARACTER, data.characterColors.parts, colors);
  character = new Character(data.character, data, creation, baseLightRadius());
  exploration = null;
  rng = new Rng(randomSeed());
  timesSeen = new Map();
  const { health, sanity, food, gold } = character;
  journal = new Journal(data.rules.journal_food_every);
  journal.add("created", {
    ...creation,
    items: character.belongings.map(toNote),
    resources: { health, sanity, food, gold },
  });
  return true;
}

function setFloorNumber(number) {
  config = { ...config, floor: number };
  settings.floor = number;
  renderTexts();
}

// Zooming in shows the whole floor at first, so it is only for developer mode.
function startExploring(zoomsIn = isDevMode) {
  jump(floor.steps.length);
  if (exploration?.floor !== floor) {
    // The events that were left on the last floor have not been seen.
    for (const event of exploration?.plannedEvents.values() ?? []) returnEvent(event, timesSeen);
    exploration = new Exploration(floor, data.exploration);
    journal.add("floor", { floor: config.floor, ...(isDevMode && { seed: floor.seed }) });
  }
  isExploring = true;
  document.body.classList.add("exploring");
  music.play("dungeon");
  renderCharacter();
  view.startExploring(exploration, !reducedMotion(), zoomsIn);
  showExploreMessage(helpMessage);
  saveGame();
  focusMap();
}

// Takes the focus away from other controls, so the keys move the character.
function focusMap() {
  $("map").focus({ preventScroll: true });
}

function stopExploring() {
  if (!isExploring) return;
  isExploring = false;
  walkNumber++;
  document.body.classList.remove("exploring");
  view.stopExploring();
}

// Goes back to the generator or, for a player, to the title screen.
function leavePlayMode() {
  playMode = false;
  stopExploring();
  if (!isDevMode) {
    showTitle();
    return;
  }
  music.stop();
  if (floor) renderStatus();
}

function showTitle() {
  music.play("title");
  $("title-status").textContent = "";
  $("continue").hidden = !hasGame();
  $(hasGame() ? "continue" : "new-game").focus();
}

async function newGame() {
  if (await canReplaceGame() && await createCharacter()) startExploring();
  else if (isExploring) {
    music.play("dungeon");
    focusMap();
  }
}

// A new game with everything at random, without going through the creation screens.
async function quickStart() {
  if (await canReplaceGame() && beginAdventure(creator.random())) startExploring();
}

// --- Saved game -----------------------------------------------------------

// There is only one, in this browser. It is saved by itself after everything that happens, except
// in the middle of an event, and it is gone when the character dies.

// If the browser does not allow saving, the adventure is still kept while the page is open.
const hasGame = () => character !== null || readStoredGame() !== null;

// Returns whether it could be saved. What is tried in developer mode is never saved.
function saveGame() {
  if (isDevMode || character.isDead) return false;
  return storeGame(packGame({ character, colors, exploration, journal, rng, timesSeen }));
}

// Goes back to the saved game. If it cannot be read, nothing changes and it throws an error.
function loadGame() {
  const game = unpackGame(readStoredGame(), data, baseLightRadius(), (savedConfig, seed) => {
    const saved = generateFloor(savedConfig, seed);
    if (!saved) throw new Error("The floor of the saved game cannot be made again");
    return { ...saved, config: savedConfig };
  });
  ({ character, exploration, journal, rng, timesSeen } = game);
  colors = { ...data.characterColors.parts, ...game.colors };
  paintCharacter(PLAYER_CHARACTER, data.characterColors.parts, colors);
  // The next floors use the settings of now.
  config = { ...baseConfig };
  setFloorNumber(exploration.floor.config.floor);
  showFloor(exploration.floor);
}

async function continueGame() {
  try {
    if (!character) loadGame();
  } catch (error) {
    console.error(error);
    $("title-status").textContent = t("title.load_failed");
    return;
  }
  startExploring();
  // The page may have been closed before choosing what to leave, or an item may make less room now.
  await leaveWhatDoesNotFit();
  if (character.isDead) endAdventure("item");
}

// The button is only to be sure, because the game is always saved.
function saveNow() {
  // Stops any walk, so its next step does not hide the message.
  walkNumber++;
  showExploreMessage(saveGame() ? "explore.saved" : "explore.save_failed");
  focusMap();
}

// Starting another game loses the saved one, so it has to be on purpose.
async function canReplaceGame() {
  if (isDevMode || !hasGame()) return true;
  const choice = await scene.ask({
    text: t("replace.text"),
    choices: [{ label: t("replace.keep") }, { label: t("replace.new") }],
  });
  scene.close();
  return choice === 1;
}

// `message` is the key of a text or a function that writes it.
function showExploreMessage(message) {
  exploreMessage = typeof message === "string" ? () => t(message) : message;
  $("message").textContent = exploreMessage();
}

function renderCharacter() {
  renderResources($("resources"), character, config.floor);
  renderSheet($("sheet"), character, useCarriedItem);
  exploration.lightRadius = character.lightRadius;
  // Which events can happen depends on what the character carries.
  exploration.planEvents((event) => canHappen(event, character), (place, replaced) => {
    if (replaced) returnEvent(replaced, timesSeen);
    return pickPossibleEvent(place);
  });
  // Death is silent from the very moment it happens, before it is told, and closing the page
  // then does not undo it.
  if (character.isDead) {
    music.stop();
    if (!isDevMode) forgetStoredGame();
  }
}

const canMove = () => isExploring && !view.isMoving && !document.querySelector("dialog[open]");

// What the events and the items act on, as js/ui/event-player.js needs it.
const currentGame = () => ({
  scene,
  data,
  character,
  rng,
  journal,
  floorNumber: config.floor,
  showsRisk: $("show-risk").checked,
  onChange: renderCharacter,
  onItemUsed: (summary) => {
    view.draw();
    showExploreMessage(summary);
  },
  onEventStarted: (event) => exploration.replaceEvent(event),
  onEventRemoved: () => exploration.removeEvent(),
});

// On a phone, the message under the map is out of sight while looking at the inventory.
function isMessageVisible() {
  const { top, bottom } = $("message").getBoundingClientRect();
  return top >= 0 && bottom <= innerHeight;
}

// Asks what to leave if there are more items than fit, out of an event, or if `unplacedItem`, which is what an
// item has turned into, does not. It may end with the character dead.
async function leaveWhatDoesNotFit(unplacedItem = null) {
  if ((character.extraItems === 0 && !unplacedItem) || character.isDead) return;
  const items = await leaveExtraItems(undefined, currentGame(), unplacedItem);
  if (items.length > 0) journal.add("items_left", { items });
  scene.close();
  saveGame();
  focusMap();
}

// Uses an item of the inventory. Nothing is spent if it would not help.
async function useCarriedItem(item) {
  if (!isExploring || document.querySelector("dialog[open]")) return;
  // Stops any walk, so its next step does not hide the message.
  walkNumber++;
  if (!item.usable || !isUseful(item, character)) {
    const note = toNote(item);
    const key = item.usable ? "explore.item_useless" : "explore.item_not_usable";
    showExploreMessage(() => t(key, { item: itemName(note) }));
    return;
  }
  const used = applyItem(item, currentGame());
  // Otherwise, it is saved once the new item has a place, so that closing the page does not lose it.
  if (!used.unplacedItem) saveGame();
  if (used.hasText || !isMessageVisible()) {
    await scene.ask({ ...used.scene, choices: [{ label: t("scene.continue") }] });
    scene.close();
  }
  focusMap();
  await leaveWhatDoesNotFit(used.unplacedItem);
  if (character.isDead) endAdventure("item");
}

// Moves with the keys, which stops any other walk.
function move(name) {
  walkNumber++;
  if (canMove()) takeStep(name);
}

// Walks step by step to a tile, as long as nothing happens on the way.
async function walkTo({ x, y }) {
  const number = ++walkNumber;
  const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
  while (view.isMoving) await pause(10);
  if (number !== walkNumber || !isExploring) return;
  for (const { name } of exploration.pathTo(x, y) ?? []) {
    while (view.isMoving) await pause(10);
    if (number !== walkNumber || !canMove()) return;
    const hadFood = character.food > 0;
    // Without food every step hurts, so going on is up to the player.
    if (takeStep(name) !== "nothing" || (hadFood && character.food === 0)) return;
    await pause(AUTO_STEP_MS);
  }
}

// Takes one step and everything it brings. Returns what was found, as in
// Exploration.move, or "death".
function takeStep(name) {
  view.turn(name);
  const from = exploration.position;
  const found = exploration.move(DIRECTIONS[name]);
  if (!found) return null;
  const before = { food: character.food, health: character.health };
  character.takeStep();
  journal.addStep(before, character);
  renderCharacter();
  view.walkFrom(from);
  if (character.isDead) {
    endAdventure("starved");
    return "death";
  }
  if (found === "exit") {
    journal.addExit();
    showExploreMessage("explore.exit");
    if (config.floor < data.rules.last_floor) offerDescent();
  } else showExploreMessage(character.food === 0 ? "explore.starving" : helpMessage);
  if (found === "event") {
    const { x, y } = exploration.position;
    const event = exploration.eventAt(x, y);
    exploration.settleEvent(event);
    // A persistent event may be about an item that the character no longer has.
    if (event && canHappen(event, character)) {
      // It saves the game when it ends. Until then, the saved one is from before this step.
      playEvent(event);
      return found;
    }
  }
  saveGame();
  return found;
}

function pickPossibleEvent(place) {
  const possible = data.events.filter((event) => canHappen(event, character));
  const event = pickEvent(possible, place, config.floor, timesSeen, rng);
  return event && drawOrder(event, rng);
}

// Going down is up to the player, but there is always an event on the way.
async function offerDescent() {
  const choice = await scene.ask({
    sprite: "exit",
    text: t("descend.text"),
    choices: [{ label: t("descend.go", { n: config.floor + 1 }) }, { label: t("descend.stay") }],
  });
  if (choice === 1) {
    scene.close();
    focusMap();
    return;
  }
  const event = pickPossibleEvent("floor_change");
  if (event && !(await playEvent(event))) return;
  scene.close();
  // Every floor uses the same settings for now, but it can have its own tiles.
  setFloorNumber(config.floor + 1);
  if (buildFloor(randomSeed())) startExploring(false);
}

// Plays an event and the ones that it starts. Returns whether the character survived.
async function playEvent(event) {
  const death = await playEvents(event, currentGame());
  if (death) {
    endAdventure(death);
    return false;
  }
  scene.close();
  saveGame();
  view.draw();
  focusMap();
  return true;
}

function openStory() {
  return storyDialog.open((date) => writeStory(journal, character, date));
}

// `cause` is "event", "item" or "starved".
async function endAdventure(cause) {
  journal.add("death", { cause });
  const again = isDevMode ? "sheet.new_character" : "title.new_game";
  const actions = ["story.open", again, isDevMode ? "explore.leave" : "title.back"];
  let action;
  do {
    action = actions[await scene.ask({
      sprite: "tombstone",
      text: t(`death.${cause}`),
      choices: actions.map((key) => ({ label: t(key) })),
    })];
    if (action === "story.open") await openStory();
  } while (action === "story.open");
  scene.close();
  character = null;
  exploration = null;
  leavePlayMode();
  if (action === again) play();
}

function onKeyDown(event) {
  if (!isExploring || event.ctrlKey || event.metaKey || event.altKey) return;
  if (document.querySelector("dialog[open]")) return;
  if (event.target.closest?.("input, select")) return;
  if (event.key === "Escape") leavePlayMode();
  const direction = MOVE_KEYS[event.code];
  if (!direction) return;
  event.preventDefault();
  move(direction);
}

// --- Page -----------------------------------------------------------------

function renderStatus() {
  const step = floor.steps[current - 1];
  const params = { ...step.params };
  if (params.dir) params.dir = t(`dir.${params.dir}`);
  $("message").textContent = t(step.key, params);
  $("progress").value = current;
  $("counter").textContent = `${current} / ${floor.steps.length}`;

  for (const phase of PHASES) {
    const button = $(`phase-${phase}`);
    const first = floor.steps.findIndex((item) => item.phase === phase);
    const total = floor.steps.filter((item) => item.phase === phase).length;
    const done = floor.steps.slice(0, current).filter((item) => item.phase === phase).length;
    const isActive = step.phase === phase;
    button.disabled = first < 0;
    button.setAttribute("aria-current", isActive ? "step" : "false");
    button.style.setProperty("--done", total ? done / total : 0);
    button.querySelector(".count").textContent =
      total === 0 ? t("phase.empty")
        : total === 1 ? t("phase.one_step") : t("phase.steps", { n: total });
  }

  const seen = floor.steps.slice(0, current);
  const countFeature = (name) =>
    seen.flatMap((item) => item.tiles).filter((tile) => tile.feature === name).length;
  $("count-event").textContent = countFeature("event");
  $("count-obstacle").textContent = countFeature("obstacle");
  // Extra rooms are shown apart, because they do not count towards max_rooms.
  const extras = seen.filter((item) => item.key === "step.extra_room").length;
  const rooms = seen.filter((item) => item.key === "step.room").length;
  $("count-room").textContent = extras > 0 ? `${rooms} + ${extras}` : rooms;
}

function renderTexts() {
  translatePage(isDevMode);
  document.title = t(isDevMode ? "app.title" : "game.title");
  $("settings-title").textContent = t("settings.title", { n: config.floor });
}

function buildPhases() {
  $("phases").replaceChildren(...PHASES.map((phase) => {
    const item = document.createElement("li");
    const button = document.createElement("button");
    const name = document.createElement("span");
    const count = document.createElement("span");
    button.type = "button";
    button.id = `phase-${phase}`;
    name.dataset.i18n = `phase.${phase}`;
    count.className = "count";
    button.append(name, count);
    // Jumps to the first step of the phase and keeps playing if it was.
    button.addEventListener("click", () => {
      leavePlayMode();
      goTo(floor.steps.findIndex((step) => step.phase === phase) + 1);
    });
    item.append(button);
    return item;
  }));
}

function buildLegendIcons() {
  for (const canvas of document.querySelectorAll("canvas[data-sprite]")) {
    canvas.width = canvas.height = 48;
    drawSprite(canvas.getContext("2d"), canvas.dataset.sprite, 0, 0, 48);
  }
  const canvas = $("legend-character");
  canvas.width = canvas.height = 48;
  drawCharacter(canvas.getContext("2d"), CHARACTER, FIRST_VIEW, 0, 0, 48);
}

function changeLanguage(language) {
  for (const select of languageSelects) select.value = language;
  setLanguage(language);
  const draft = settings.read();
  renderTexts();
  settings.render(draft);
  settings.showErrors([]);
  setPlaying(playing);
  if (floor) renderStatus();
  if (isExploring) {
    showExploreMessage(exploreMessage);
    renderCharacter();
  }
  save();
}

const isMusicSilent = () => music.isMuted || music.volume === 0;

function renderMusicControls() {
  for (const button of document.querySelectorAll(".music-toggle")) {
    button.setAttribute("aria-pressed", !isMusicSilent());
  }
  for (const slider of document.querySelectorAll(".volume")) {
    slider.value = music.isMuted ? 0 : Math.round(music.volume * 100);
  }
}

function bindControls() {
  addEventListener("hashchange", () => {
    if (wantsDevMode() === isDevMode || document.querySelector("dialog[open]")) return;
    setPlaying(false);
    stopExploring();
    playMode = false;
    character = null;
    openMode();
  });
  $("new-map").addEventListener("click", () => generateFromForm(randomSeed()));
  $("seed-form").addEventListener("submit", (event) => {
    event.preventDefault();
    generateFromForm($("seed").value.trim() || randomSeed());
  });
  $("play").addEventListener("click", togglePlay);
  $("back").addEventListener("click", () => jump(current - 1));
  $("forward").addEventListener("click", () => jump(current + 1));
  $("to-start").addEventListener("click", () => jump(1));
  $("to-end").addEventListener("click", () => jump(floor.steps.length));
  $("progress").addEventListener("input", () => jump($("progress").valueAsNumber));
  $("speed").addEventListener("change", save);
  $("explore").addEventListener("click", play);
  $("open-story").addEventListener("click", async () => {
    await openStory();
    focusMap();
  });
  $("new-character").addEventListener("click", newGame);
  $("new-game").addEventListener("click", newGame);
  $("quick-start").addEventListener("click", quickStart);
  $("continue").addEventListener("click", continueGame);
  $("save-game").addEventListener("click", saveNow);
  $("leave").addEventListener("click", leavePlayMode);
  addEventListener("keydown", onKeyDown);
  view.lightsWay = touchLayout.matches;
  touchLayout.addEventListener("change", () => {
    view.lightsWay = touchLayout.matches;
    view.draw();
    if (isExploring) showExploreMessage(exploreMessage);
  });
  $("map").addEventListener("pointermove", (event) => {
    view.pointAt({ x: event.clientX, y: event.clientY });
  });
  $("map").addEventListener("pointerleave", () => view.pointAt(null));
  $("map").addEventListener("click", (event) => {
    if (isExploring) walkTo(view.tileAt({ x: event.clientX, y: event.clientY }));
  });
  $("show-path").addEventListener("change", () => {
    view.showPath = $("show-path").checked;
    view.draw();
    save();
  });
  $("show-risk").addEventListener("change", save);
  for (const select of languageSelects) {
    select.addEventListener("change", () => changeLanguage(select.value));
  }
  for (const button of document.querySelectorAll(".music-toggle")) {
    button.addEventListener("click", () => {
      if (isMusicSilent()) {
        music.isMuted = false;
        music.volume ||= DEFAULT_VOLUME;
      } else music.isMuted = true;
      renderMusicControls();
      save();
      if (isExploring) focusMap();
    });
  }
  for (const slider of document.querySelectorAll(".volume")) {
    slider.addEventListener("input", () => {
      music.isMuted = false;
      music.volume = slider.valueAsNumber / 100;
      renderMusicControls();
    });
    slider.addEventListener("change", save);
    // After dragging it, the arrow keys move the character again.
    slider.addEventListener("pointerup", () => { if (isExploring) focusMap(); });
  }
  $("settings-form").addEventListener("submit", (event) => {
    event.preventDefault();
    generateFromForm(randomSeed());
  });
  $("reset").addEventListener("click", () => {
    settings.render(baseConfig);
    settings.showErrors([]);
  });
  $("copy").addEventListener("click", async () => {
    const valid = settings.readValid();
    if (!valid) return;
    let result = "settings.copied";
    try {
      await navigator.clipboard.writeText(JSON.stringify(valid, null, 2));
    } catch {
      result = "settings.copy_failed";
    }
    $("copy").textContent = t(result);
    setTimeout(() => { $("copy").textContent = t("settings.copy"); }, 1500);
  });
}

async function loadJson(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`File not found: ${path}`);
  try {
    return await response.json();
  } catch (error) {
    throw new Error(`${path} is not valid JSON: ${error.message}`);
  }
}

// Loads everything that play mode needs. Items and events are one file each.
async function loadGameData() {
  const [
    exploration, rules, characterSettings, characterColors, floorTiles, traits, loot, itemIndex, eventIndex,
  ] = await Promise.all([
    "settings/exploration", "settings/rules", "settings/character", "settings/character_colors",
    "settings/floor_tiles", "traits", "loot", "items/index", "events/index",
  ].map((name) => loadJson(`content/${name}.json`)));
  const items = await Promise.all(itemIndex.map((id) => loadJson(`content/items/${id}.json`)));
  const { stats } = characterSettings;
  const itemProblems = [
    ...validateTiers(items, rules), ...validateUsable(items, stats), ...validateRandomBonuses(items, stats),
    ...validateKeys(items), ...validateLoot(loot, stats, items),
  ];
  if (itemProblems.length > 0) throw new Error(itemProblems.join("; "));
  // The folder of an event tells where it happens.
  const events = await Promise.all(Object.entries(eventIndex).flatMap(([place, ids]) =>
    ids.map(async (id) => ({ ...await loadJson(`content/events/${place}/${id}.json`), place }))));
  for (const event of events) {
    const problems = validateEvent(event, stats, { items, loot });
    if (problems.length > 0) throw new Error(`Event ${event.id}: ${problems.join("; ")}`);
  }
  const chainProblems = validateChains(events);
  if (chainProblems.length > 0) throw new Error(`Events: ${chainProblems.join("; ")}`);
  return {
    exploration, rules, character: characterSettings, characterColors, floorTiles, traits, items, loot, events,
  };
}

// Opens the generator or the title screen, depending on the address.
function openMode() {
  isDevMode = wantsDevMode();
  document.body.classList.toggle("dev", isDevMode);
  // What was tried in the generator does not change the game that players see.
  const saved = isDevMode ? loadSaved() : {};
  // Settings saved by an older version may lack newer fields.
  config = { ...baseConfig, ...saved.config, floor: baseConfig.floor };
  if (validateFloorConfig(config).length > 0) config = { ...baseConfig };
  if (saved.speed in STEPS_PER_SECOND) $("speed").value = saved.speed;
  view.showPath = saved.showPath === true;
  $("show-path").checked = view.showPath;
  renderTexts();
  settings.render(config);
  if (isDevMode) {
    music.stop();
    generate(saved.seed ?? randomSeed());
  } else showTitle();
}

async function start() {
  preventDoubleClick();
  const saved = loadSaved();
  const language = saved.language in LANGUAGES ? saved.language : "es";
  for (const select of languageSelects) {
    select.replaceChildren(
      ...Object.entries(LANGUAGES).map(([code, name]) => new Option(name, code)),
    );
    select.value = language;
  }
  music.isMuted = saved.isMuted === true;
  if (saved.volume >= 0 && saved.volume <= 1) music.volume = saved.volume;
  // Shown unless the player has turned it off.
  $("show-risk").checked = saved.showsRisk !== false;
  renderMusicControls();
  // Nobody waits for it: the music starts whenever it is ready.
  music.load();
  buildPhases();

  addInterfaceTexts(await loadJson("content/interface.json"));
  setLanguage(language);
  $("title-status").textContent = t("app.loading");
  [baseConfig, data] = await Promise.all([
    loadJson("content/settings/floor_01.json"),
    loadGameData(),
  ]);
  addContentTexts(data);
  const sprites = [...data.events, ...data.items].map(({ sprite }) => sprite).filter(Boolean);
  const icons = data.events.map(({ icon }) => icon).filter((icon) => icon && icon !== NO_ICON);
  await loadSprites([
    ...GAME_SPRITES, ...viewSprites(CHARACTER), DEFAULT_EVENT_SPRITE,
    ...sprites, ...icons, ...tileImages(data.floorTiles),
  ]);
  await titleScreen.load();
  buildLegendIcons();
  creator = new CharacterCreator($("creator"), data.character, data.traits, data.characterColors);

  bindControls();
  document.body.classList.add("ready");
  openMode();
}

start().catch((error) => {
  console.error(error);
  $("message").textContent = $("title-status").textContent = t("error.load") === "error.load"
    ? "No se han podido cargar los datos. / The data could not be loaded."
    : t("error.load");
});
