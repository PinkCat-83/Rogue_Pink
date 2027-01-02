import assert from "node:assert/strict";
import { test } from "node:test";

import { DEFAULT_EVENT_SPRITE, eventPicture } from "../js/ui/sprites.js";

const loaded = (...names) => (name) => names.includes(name);

test("an event with its own image shows it", () => {
  assert.equal(eventPicture("chest", loaded("chest", DEFAULT_EVENT_SPRITE)), "chest");
});

test("an event without an image, or whose image is missing, shows the default one", () => {
  for (const sprite of [undefined, "event", "lost"]) {
    assert.equal(eventPicture(sprite, loaded("event", DEFAULT_EVENT_SPRITE)), DEFAULT_EVENT_SPRITE);
  }
});

test("without the default image, events are shown as they are", () => {
  for (const sprite of [undefined, "event", "chest", "lost"]) {
    assert.equal(eventPicture(sprite, loaded("event", "chest")), sprite);
  }
});
