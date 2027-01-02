// Turns the adventure being played into plain data that can be kept as JSON, and back.
// Items, traits and events are kept as ids, so a saved game follows the changes made to their
// files later. What no longer exists is left out.
// Pure rules: nothing here knows about the screen or where the data is kept.

import { Character } from "./character.js";
import { Exploration } from "./exploration.js";
import { Journal } from "./journal.js";
import { Rng } from "./rng.js";

// Change it when the games saved until now can no longer be read.
export const SAVE_VERSION = 1;

// The order of the options is their luck in the draw, so it is part of the event.
const packEvents = (events) => [...events].map(([key, { id, options }]) => ({
  key, id, options: options.map((option) => option.id),
}));

function unpackEvents(saved, events) {
  return new Map(saved.flatMap(({ key, id, options }) => {
    const event = events.find((other) => other.id === id);
    if (!event) return [];
    // Options added to the file since then go last.
    const place = (option) => (options.includes(option.id) ? options.indexOf(option.id) : Infinity);
    const sorted = [...event.options].sort((a, b) => (place(a) < place(b) ? -1 : Number(place(a) > place(b))));
    return [[key, { ...event, options: sorted }]];
  }));
}

function packExploration(exploration) {
  const { floor, position, discovered, finishedEvents, persistentEvents, plannedEvents } = exploration;
  return {
    seed: floor.seed,
    config: floor.config,
    size: floor.grid.tiles.size,
    position,
    discovered: [...discovered],
    finishedEvents: [...finishedEvents],
    persistentEvents: packEvents(persistentEvents),
    plannedEvents: packEvents(plannedEvents),
  };
}

// `floor` is the one made again from its seed and its settings. If the generator has changed and
// it is not the same one, it is explored from the start.
function unpackExploration(saved, floor, data) {
  const exploration = new Exploration(floor, data.exploration);
  const { x, y } = saved.position;
  if (floor.grid.tiles.size !== saved.size || !floor.grid.get(x, y)) return exploration;
  exploration.position = { x, y };
  exploration.discovered = new Set(saved.discovered);
  exploration.finishedEvents = new Set(saved.finishedEvents);
  exploration.persistentEvents = unpackEvents(saved.persistentEvents, data.events);
  exploration.plannedEvents = unpackEvents(saved.plannedEvents, data.events);
  return exploration;
}

// `floor.config` has to hold the settings that the floor was made with.
export function packGame({ character, colors, exploration, journal, rng, timesSeen }) {
  return {
    version: SAVE_VERSION,
    character: character.pack(),
    colors,
    exploration: packExploration(exploration),
    journal: { steps: journal.steps, entries: journal.entries },
    rng: rng.state,
    timesSeen: [...timesSeen],
  };
}

// The opposite of packGame. `data` holds the contents of the data files, and `makeFloor` receives
// the settings and the seed of the floor and makes it again.
export function unpackGame(saved, data, baseLightRadius, makeFloor) {
  const character = Character.unpack(data.character, data, saved.character, baseLightRadius);
  const journal = new Journal(data.rules.journal_food_every);
  journal.steps = saved.journal.steps;
  journal.entries = saved.journal.entries;
  const rng = new Rng("");
  rng.state = saved.rng;
  const { config, seed } = saved.exploration;
  const exploration = unpackExploration(saved.exploration, makeFloor(config, seed), data);
  return {
    character, colors: saved.colors, exploration, journal, rng, timesSeen: new Map(saved.timesSeen),
  };
}
