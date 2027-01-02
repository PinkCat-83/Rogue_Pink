// How a character is seen on the map, depending on where it looks. Its images are in
// content/images/playable_characters/, with its number of three digits: 001-left, 001-up and
// 001-down. There is none for the right, which is the left one mirrored.

import { drawSprite, hasSprite, recolorSprite } from "./sprites.js";

// The only character for now.
export const CHARACTER = "001";
// The same character with the colors chosen by the player: the one being created, and the one that
// explores the map. They are drawn like any other character.
export const PREVIEW_CHARACTER = `${CHARACTER}-preview`;
export const PLAYER_CHARACTER = `${CHARACTER}-player`;
// Where it looks before taking any step.
export const FIRST_VIEW = "down";

export const viewSprites = (character) => ["left", "up", "down"].map((view) => `${character}-${view}`);

// Makes the views of `newCharacter`, which are the ones of CHARACTER with other colors. `parts` has
// the color of each part in the images, and `colors`, the new ones: { eyes, face, clothes, details }.
export function paintCharacter(newCharacter, parts, colors) {
  const changes = Object.fromEntries(
    Object.entries(parts).map(([part, color]) => [color, colors[part]]),
  );
  const newNames = viewSprites(newCharacter);
  viewSprites(CHARACTER).forEach((name, index) => recolorSprite(name, newNames[index], changes));
}

const spriteOf = (character, direction) => `${character}-${direction === "right" ? "left" : direction}`;

// Where the character looks after turning to a direction. Without an image for it, it goes on
// looking the same way. Directions are the names of the ones in DIRECTIONS.
export const turnTo = (character, view, direction, isLoaded = hasSprite) =>
  (isLoaded(spriteOf(character, direction)) ? direction : view);

// The image of a view and whether it is mirrored. The left one replaces any that is missing.
export function characterView(character, view, isLoaded = hasSprite) {
  const sprite = spriteOf(character, view);
  return {
    name: isLoaded(sprite) ? sprite : spriteOf(character, "left"),
    isMirrored: view === "right",
  };
}

// Draws a character in a square, like drawSprite.
export function drawCharacter(context, character, view, x, y, size, limit = null) {
  const { name, isMirrored } = characterView(character, view);
  drawSprite(context, name, x, y, size, limit, isMirrored);
}
