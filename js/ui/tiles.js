// Which images the walls, the floor and the obstacles of the map have. They are in
// content/settings/floor_tiles.json, by floor, all optional: without theirs, they are plain colors.

import { Rng } from "../core/rng.js";

// How often a wall or a piece of floor has one of its extra images, if there are any.
const EXTRA_CHANCE = 1 / 6;

// Every image named in the tiles of any floor: { number of the floor: its tiles }.
export const tileImages = (byFloor) => Object.values(byFloor).flatMap((tiles) => Object.values(tiles).flat());

// The tiles of a floor. One that has none looks like floor 1.
export const tilesOfFloor = (byFloor, number) => byFloor[number] ?? byFloor[1] ?? {};

// The images of a place of the map, from the bottom one to the top one. An extra one goes over the
// usual one, so it can have transparent parts. `kind` is "wall", "floor" or "obstacle".
// Always the same for a place and a seed, so the map does not change while walking.
export function imagesAt(tiles, kind, { x, y }, seed) {
  // Obstacles have no usual image: all of theirs are equally likely.
  const isObstacle = kind === "obstacle";
  const usual = !isObstacle && tiles[kind] ? [tiles[kind]] : [];
  const extras = tiles[isObstacle ? "obstacles" : `extra_${kind}s`] ?? [];
  if (extras.length === 0) return usual;
  const rng = new Rng(`${seed} ${kind} ${x},${y}`);
  return isObstacle || rng.chance(EXTRA_CHANCE) ? [...usual, rng.pick(extras)] : usual;
}
