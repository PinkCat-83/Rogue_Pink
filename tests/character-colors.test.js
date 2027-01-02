import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { recolorPixels } from "../js/ui/sprites.js";

const readJson = (path) => JSON.parse(readFileSync(new URL(`../content/${path}`, import.meta.url), "utf8"));
const { parts, palette } = readJson("settings/character_colors.json");
const texts = readJson("interface.json");

test("the sliders have valid colors, without repeating any, and the ones of the images", () => {
  for (const color of palette) assert.match(color, /^#[0-9a-f]{6}$/);
  assert.equal(new Set(palette).size, palette.length);
  for (const [part, color] of Object.entries(parts)) {
    assert.ok(palette.includes(color), `${part}: ${color} is not in the palette`);
  }
});

test("each part has its own color in the images, and its name", () => {
  assert.equal(new Set(Object.values(parts)).size, Object.keys(parts).length);
  for (const part of Object.keys(parts)) assert.ok(texts[`creator.color.${part}`], part);
});

test("colors change all at once, and the rest stay as they are", () => {
  const pixels = new Uint8ClampedArray([
    0, 0, 0, 255, 255, 255, 255, 255, 1, 2, 3, 255, 0, 0, 0, 0,
  ]);
  recolorPixels(pixels, { "#000000": "#ffffff", "#ffffff": "#000000" });
  assert.deepEqual([...pixels], [
    255, 255, 255, 255, 0, 0, 0, 255, 1, 2, 3, 255, 255, 255, 255, 0,
  ]);
});
