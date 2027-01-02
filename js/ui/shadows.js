// Shadows on the floor: right under the walls, always the same, and at the feet of the character.
// They are only seen: they do not change the rules.

// In tiles: an image of 8x8 has 8 pixels in each one.
const HEIGHT = 1.5 / 8;
// How far from the end of the wall a shadow starts, when no other wall is there.
const INSET = 0.5 / 8;
// The oval at the feet of the character: its center, from the corner of the tile, and its size.
const CHARACTER_SHADOW = { x: 0.5, y: 0.87, width: 0.7, height: 0.19 };

// The shadows of the walls, as rectangles in tiles: [x, y, width, height]. `tiles` are the ones of
// the floor and `isFloor` receives a position and tells whether there is floor.
export function shadowsOf(tiles, isFloor) {
  const isUnderWall = (x, y) => isFloor(x, y) && !isFloor(x, y - 1);
  const shadows = [];
  for (const { x, y } of tiles) {
    // Each row of tiles under the same wall has one shadow, found from its first tile.
    if (!isUnderWall(x, y) || isUnderWall(x - 1, y)) continue;
    let end = x + 1;
    while (isUnderWall(end, y)) end++;
    const left = isFloor(x - 1, y) ? x + INSET : x;
    const right = isFloor(end, y) ? end - INSET : end;
    shadows.push([left, y, right - left, HEIGHT]);
  }
  return shadows;
}

// Draws them, with `darkness` and `characterDarkness` from 0 to 1. `character` is where it stands on
// the floor, in tiles; `size` is the one of a tile and `toX` and `toY` turn tiles into whole pixels.
export function drawShadows(
  context, shadows, darkness, character, characterDarkness, toX, toY, size,
) {
  const walls = new Path2D();
  for (const [x, y, width, height] of shadows) {
    const left = toX(x);
    const top = toY(y);
    walls.rect(left, top, toX(x + width) - left, toY(y + height) - top);
  }
  context.fillStyle = `rgb(0 0 0 / ${darkness})`;
  context.fill(walls);

  // Only out of the shadows of the walls, which would get darker with this one on them.
  const outside = new Path2D(walls);
  outside.rect(0, 0, context.canvas.width, context.canvas.height);
  context.save();
  context.clip(outside, "evenodd");
  const { x, y, width, height } = CHARACTER_SHADOW;
  context.beginPath();
  context.ellipse(
    toX(character.x + x), toY(character.y + y), width / 2 * size, height / 2 * size,
    0, 0, Math.PI * 2,
  );
  context.fillStyle = `rgb(0 0 0 / ${characterDarkness})`;
  context.fill();
  context.restore();
}
