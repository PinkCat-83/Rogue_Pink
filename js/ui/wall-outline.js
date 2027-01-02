// Black outline of the walls of the map. It goes around each group of walls, not around each wall.

import { keyOf } from "../core/grid.js";

const COLOR = "#000000";
// Width of the line, in tiles: one pixel of an 8x8 image.
const WIDTH = 1 / 8;

// The parts of a wall that the line takes, as rectangles in tiles: [x, y, width, height].
// `isWall` receives a position and tells whether there is a wall.
export function outlineOf({ x, y }, isWall) {
  const far = 1 - WIDTH;
  const parts = [];
  if (!isWall(x, y - 1)) parts.push([x, y, 1, WIDTH]);
  if (!isWall(x, y + 1)) parts.push([x, y + far, 1, WIDTH]);
  if (!isWall(x - 1, y)) parts.push([x, y, WIDTH, 1]);
  if (!isWall(x + 1, y)) parts.push([x + far, y, WIDTH, 1]);
  // Where the outline turns around a corner of this wall, the lines of its two neighbors only
  // meet if this one has a dot there.
  for (const dy of [-1, 1]) {
    for (const dx of [-1, 1]) {
      if (isWall(x + dx, y) && isWall(x, y + dy) && !isWall(x + dx, y + dy)) {
        parts.push([dx < 0 ? x : x + far, dy < 0 ? y : y + far, WIDTH, WIDTH]);
      }
    }
  }
  return parts;
}

// `toX` and `toY` turn tiles into whole pixels.
export function drawWallOutline(context, walls, toX, toY) {
  const keys = new Set(walls.map(({ x, y }) => keyOf(x, y)));
  const isWall = (x, y) => keys.has(keyOf(x, y));
  context.fillStyle = COLOR;
  for (const wall of walls) {
    for (const [x, y, width, height] of outlineOf(wall, isWall)) {
      const left = toX(x);
      const top = toY(y);
      context.fillRect(left, top, toX(x + width) - left, toY(y + height) - top);
    }
  }
}
