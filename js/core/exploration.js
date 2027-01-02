// Walking through a finished floor: movement and what the light reaches.
// Pure rules: nothing here knows about the screen. The floor is never modified.

import { NO_ICON } from "./events.js";
import { keyOf } from "./grid.js";

// Where a tile is: "room" or "corridor".
const placeOf = (tile) => (tile.room === null ? "corridor" : "room");

export class Exploration {
  // `settings.darkness_by_distance` holds one value per tile of distance, from
  // 0 (clear) to 1 (black). Its length is how far the light normally reaches.
  // `settings.shadow_darkness` is how dark the shadows of the walls are, from 0 (none) to 1 (black),
  // and `settings.character_shadow_darkness`, the one of the character.
  constructor(floor, settings) {
    this.floor = floor;
    this.darknessByDistance = settings.darkness_by_distance;
    this.shadowDarkness = settings.shadow_darkness ?? 0;
    this.characterShadowDarkness = settings.character_shadow_darkness ?? 0;
    this.position = { ...floor.start };
    // Keys of the tiles that the light has ever reached.
    this.discovered = new Set();
    this.lightRadius = this.darknessByDistance.length - 1;
    this.finishedEvents = new Set();
    // Events that stay on their tile: { key: event }.
    this.persistentEvents = new Map();
    // Events that are waiting on a tile that the light has reached: { key: event }.
    this.plannedEvents = new Map();
  }

  get lightRadius() {
    return this.radius;
  }

  set lightRadius(radius) {
    this.radius = radius;
    this.discover();
  }

  discover() {
    const { x, y } = this.position;
    for (let dy = -this.radius; dy <= this.radius; dy++) {
      for (let dx = -this.radius; dx <= this.radius; dx++) {
        this.discovered.add(keyOf(x + dx, y + dy));
      }
    }
  }

  // Whether the character can step on a tile, as far as the player knows. Without any light, it can
  // still feel its way to the tiles at its sides.
  canEnter(tile) {
    const { x, y } = this.position;
    return tile.feature !== "obstacle" && (this.discovered.has(keyOf(tile.x, tile.y))
      || Math.abs(tile.x - x) + Math.abs(tile.y - y) === 1);
  }

  // Keys of the tiles that pathTo finds a way to, and of the one where the character is.
  reachable() {
    const { x, y } = this.position;
    return this.floor.grid.reachableFrom(x, y, (tile) => this.canEnter(tile));
  }

  // Directions to walk to a tile, or null when the character cannot go there or
  // does not know the way yet. It avoids events and the exit whenever it can, but not
  // the events that the player has no way to know about, which would give them away.
  pathTo(x, y) {
    const { grid } = this.floor;
    const canEnter = (tile) => this.canEnter(tile);
    const isQuiet = (tile) => (tile.x === x && tile.y === y) || (tile.feature !== "exit"
      && (tile.feature !== "event" || this.isFinished(tile.x, tile.y)
        || this.isSecret(tile.x, tile.y)));
    return grid.shortestPath(this.position, { x, y }, (tile) => canEnter(tile) && isQuiet(tile))
      ?? grid.shortestPath(this.position, { x, y }, canEnter);
  }

  // Tries to move one tile. Returns null when something blocks the way;
  // otherwise, what was found: "event", "exit" or "nothing".
  move(direction) {
    const x = this.position.x + direction.x;
    const y = this.position.y + direction.y;
    const tile = this.floor.grid.get(x, y);
    if (!tile || tile.feature === "obstacle") return null;
    this.position = { x, y };
    this.discover();
    if (tile.feature === "exit") return "exit";
    if (tile.feature === "event" && !this.isFinished(x, y)) {
      return "event";
    }
    return "nothing";
  }

  // Decides which event waits on each event tile that the light has reached, so the map can
  // show its icon. One that can no longer happen is replaced. `canHappen` receives an event;
  // `pick`, the place and the event that is replaced, or null, and returns an event or null.
  planEvents(canHappen, pick) {
    for (const tile of this.floor.grid.tiles.values()) {
      const key = keyOf(tile.x, tile.y);
      if (tile.feature !== "event" || !this.discovered.has(key)
        || this.finishedEvents.has(key) || this.persistentEvents.has(key)) continue;
      const planned = this.plannedEvents.get(key) ?? null;
      if (planned && canHappen(planned)) continue;
      const event = pick(placeOf(tile), planned);
      if (event) this.plannedEvents.set(key, event);
      else this.plannedEvents.delete(key);
    }
  }

  // The event of a tile, whether it is waiting or was found and stays there, or null.
  eventAt(x, y) {
    const key = keyOf(x, y);
    return this.persistentEvents.get(key) ?? this.plannedEvents.get(key) ?? null;
  }

  // Whether an event without an icon, which has not been found yet, waits on a tile.
  isSecret(x, y) {
    return this.plannedEvents.get(keyOf(x, y))?.icon === NO_ICON;
  }

  // Call when an event happens on this tile. It disappears, whatever the player
  // decides, unless it is persistent: then it happens again on every visit, until an
  // outcome removes it.
  settleEvent(event) {
    const key = keyOf(this.position.x, this.position.y);
    this.plannedEvents.delete(key);
    if (event?.persistent_event) this.persistentEvents.set(key, event);
    else this.finishedEvents.add(key);
  }

  // Call when an event is started by the one of this tile. If it is persistent, it stays here
  // instead of the other one. It does nothing on the exit, where events happen on the way down.
  replaceEvent(event) {
    const { x, y } = this.position;
    if (!event.persistent_event || this.floor.grid.get(x, y).feature !== "event") return;
    this.finishedEvents.delete(keyOf(x, y));
    this.persistentEvents.set(keyOf(x, y), event);
  }

  // Call when an outcome removes the persistent event of this tile. It does nothing if there
  // is none, as when the event happens on the way down.
  removeEvent() {
    const key = keyOf(this.position.x, this.position.y);
    if (this.persistentEvents.delete(key)) this.finishedEvents.add(key);
  }

  isFinished(x, y) {
    return this.finishedEvents.has(keyOf(x, y));
  }

  // Darkness of a tile seen from a position, from 0 to 1. Distance is counted
  // in squares around the character, so diagonals are as close as sides.
  darknessAt(x, y, from = this.position) {
    const distance = Math.max(Math.abs(x - from.x), Math.abs(y - from.y));
    if (distance === 0) return this.darknessByDistance[0];
    if (distance > this.lightRadius) return 1;
    // The edge of the light keeps its darkness when the radius changes.
    const fromEdge = this.lightRadius - distance;
    return this.darknessByDistance.at(-1 - fromEdge) ?? this.darknessByDistance[0];
  }
}
