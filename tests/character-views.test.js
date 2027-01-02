import assert from "node:assert/strict";
import { test } from "node:test";

import { characterView, FIRST_VIEW, turnTo, viewSprites } from "../js/ui/character-views.js";

const all = (name) => viewSprites("001").includes(name);
const onlyLeft = (name) => name === "001-left";

test("a character has an image for each direction, and the right is the left mirrored", () => {
  const seen = ["left", "right", "up", "down"].map((view) => characterView("001", view, all));
  assert.deepEqual(seen, [
    { name: "001-left", isMirrored: false },
    { name: "001-left", isMirrored: true },
    { name: "001-up", isMirrored: false },
    { name: "001-down", isMirrored: false },
  ]);
});

test("a character turns to where it goes", () => {
  for (const direction of ["left", "right", "up", "down"]) {
    assert.equal(turnTo("001", "down", direction, all), direction);
  }
});

test("without some images, a character goes on looking the same way", () => {
  assert.deepEqual(characterView("001", FIRST_VIEW, onlyLeft), { name: "001-left", isMirrored: false });
  assert.equal(turnTo("001", "right", "up", onlyLeft), "right");
  assert.equal(turnTo("001", "right", "left", onlyLeft), "left");
});
