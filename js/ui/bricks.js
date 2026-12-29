// Brick pattern of the floor of the map, drawn over its plain color.

// Bricks along a tile and rows of them in it. Every other row is shifted half a brick.
const BRICKS_PER_TILE = 2;
const ROWS_PER_TILE = 4;
// Part of a tile that the gap between two bricks takes up.
const GAP = 1 / 16;
const COLORS = { gap: "#0c4a20", worn: "#195f31" };
// One brick out of this many has the other color, so the floor does not look so even.
const WORN_EVERY = 6;
// Size of a tile, in pixels, where the pattern starts to show and where it is fully seen.
// On a smaller one, as in the view of the whole floor, it would only be noise.
const FADE = { from: 12, to: 28 };

// Always the same for a brick, so the floor does not change while walking.
function isWorn(column, row) {
  const mixed = Math.imul(column, 73856093) ^ Math.imul(row, 19349663);
  return (Math.imul(mixed ^ (mixed >>> 13), 1274126177) >>> 16) % WORN_EVERY === 0;
}

// `toX` and `toY` turn tiles into whole pixels, so the bricks of adjacent tiles always meet.
export function drawBricks(context, tile, toX, toY, size) {
  const opacity = Math.min(1, (size - FADE.from) / (FADE.to - FADE.from));
  if (opacity <= 0) return;
  const gap = Math.max(1, Math.round(size * GAP));
  const right = toX(tile.x + 1);
  context.save();
  context.globalAlpha = opacity;
  for (let line = 0; line < ROWS_PER_TILE; line++) {
    const row = tile.y * ROWS_PER_TILE + line;
    const top = toY(row / ROWS_PER_TILE);
    const height = toY((row + 1) / ROWS_PER_TILE) - top;
    const shift = line % 2 / 2;
    // A shifted row has half a brick at each end: the other half is in the next tile.
    for (let index = 0; index < BRICKS_PER_TILE + shift; index++) {
      const column = tile.x * BRICKS_PER_TILE + index;
      const start = toX((column - shift) / BRICKS_PER_TILE);
      const left = Math.max(toX(tile.x), start);
      const end = Math.min(right, toX((column - shift + 1) / BRICKS_PER_TILE));
      if (isWorn(column, row)) {
        context.fillStyle = COLORS.worn;
        context.fillRect(left, top, end - left, height);
      }
      context.fillStyle = COLORS.gap;
      if (start >= toX(tile.x)) context.fillRect(start, top, gap, height);
    }
    context.fillRect(toX(tile.x), top, right - toX(tile.x), gap);
  }
  context.restore();
}
