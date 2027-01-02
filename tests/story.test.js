import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Journal } from "../js/core/journal.js";
import { addContentTexts, addInterfaceTexts, setLanguage, t } from "../js/ui/i18n.js";
import { writeStory } from "../js/ui/story.js";

const read = (path) => JSON.parse(readFileSync(new URL(`../content/${path}`, import.meta.url)));

globalThis.document = { documentElement: {} };
addInterfaceTexts(read("interface.json"));
// Made up here, so rewriting the texts of the game does not break the test.
const both = (text) => ({ es: `${text} (es)`, en: `${text} (en)` });
addContentTexts({
  items: ["knife", "rope", "torch"].map((id) => ({
    id, name: both(`the ${id}`), usable: [{ text: both("Glug") }, { text: [both("Burp"), both("Ouch")] }],
  })),
  traits: [{ id: "brave", name: both("Brave"), description: both("Fears nothing") }],
  events: [{
    id: "ambush",
    text: [both("It is quiet"), both("Someone jumps out")],
    options: [
      { id: "do_nothing", label: both("Stay still"), result: { text: both("Nothing") } },
      { id: "fight", label: both("Fight with {item}"), success: { text: both("Won") }, failure: { text: [both("Fled"), both("Lost")] } },
    ],
  }],
});

const walk = (journal, states) => {
  for (let i = 1; i < states.length; i++) journal.addStep(states[i - 1], states[i]);
};
const foods = (...values) => values.map((food) => ({ food, health: 150 }));

test("food is written down once every ten", () => {
  const journal = new Journal(10);
  walk(journal, foods(...Array.from({ length: 101 }, (_, i) => 100 - i)));
  assert.deepEqual(journal.entries.map(({ total }) => total), [90, 80, 70, 60, 50, 40, 30, 20, 10, 0]);
  assert.deepEqual(journal.entries.map(({ step }) => step), [10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
});

test("hunger adds up in one entry until something else happens", () => {
  const journal = new Journal(10);
  const states = [10, 9, 8, 7].map((health) => ({ food: 0, health }));
  walk(journal, states.slice(0, 3));
  journal.add("exit");
  walk(journal, states.slice(2));
  const hunger = journal.entries.filter(({ type }) => type === "hunger");
  assert.deepEqual(hunger.map(({ amount, total }) => [amount, total]), [[-2, 8], [-1, 7]]);
  assert.deepEqual([hunger[0].step, hunger[0].lastStep], [1, 2]);
});

test("the exit is discovered once per floor", () => {
  const journal = new Journal(10);
  journal.add("floor");
  journal.addExit();
  journal.addExit();
  journal.add("floor");
  journal.addExit();
  assert.equal(journal.entries.filter(({ type }) => type === "exit").length, 2);
});

test("the story has every text, choice and change, in any language", () => {
  const journal = new Journal(10);
  journal.add("created", {
    name: "Alba", gender: "woman", stats: { strength: 5 }, traits: ["brave"], items: [{ id: "rope" }], resources: { health: 150 },
  });
  journal.add("floor", { floor: 1, seed: "demo" });
  journal.add("floor", { floor: 2 });
  walk(journal, foods(91, 90));
  journal.add("event", {
    event: "ambush",
    offers: [{ id: "do_nothing", risk: null }, { id: "fight", item: { id: "knife", variation: 1 }, risk: "risky" }],
    chosen: 1,
    outcome: "failure",
    changes: [{ resource: "health", amount: -20, total: 130 }],
    textVariant: 1,
    outcomeVariant: 1,
    lostItem: { id: "knife", variation: 1 },
    foundItem: { id: "torch", variation: -1 },
    leftItems: [{ id: "rope", variation: 0 }],
  });
  walk(journal, [{ food: 0, health: 1 }, { food: 0, health: 0 }]);
  journal.add("item_used", {
    item: { id: "rope", variation: 0 }, isSpent: true, result: 1, textVariant: 1,
    changes: [{ resource: "health", amount: 35, total: 145 }, { resource: "strength", amount: -2, total: 3 }],
    lostItem: { id: "knife", variation: 0 }, foundItem: { id: "torch", variation: 0 }, showsChances: true,
  });
  journal.add("item_used", {
    item: { id: "torch", variation: 0 }, isSpent: true, result: 0, textVariant: null, changes: [], newItem: { id: "knife", variation: 0 },
  });
  journal.addExit();
  journal.add("death", { cause: "starved" });
  const character = {
    name: "Alba", health: 0, sanity: 5, food: 0, gold: 0, isDead: true, belongings: [{ id: "torch" }],
  };

  for (const language of ["es", "en"]) {
    setLanguage(language);
    const story = writeStory(journal, character, "today");
    const item = (id) => `the ${id} (${language})`;
    for (const text of [
      t("story.title_named", { name: "Alba" }), t("story.name", { name: "Alba" }),
      t("story.gender", { gender: t("gender.woman") }),
      `${t("stat.strength")}: 5`, `Fears nothing (${language})`, "demo", t("story.floor", { floor: 2 }),
      t("story.food", { step: 1, total: 90 }),
      `Someone jumps out (${language})`, `- Stay still (${language})`,
      t("story.choice", { option: `Fight with ${item("knife")} +1 (${language})` }),
      t("story.failure"), `Lost (${language})`,
      t("story.change", { resource: t("resource.health"), amount: "−20", before: 150, after: 130 }),
      t("scene.lost_item", { item: `${item("knife")} +1` }),
      t("scene.found_item", { item: `${item("torch")} −1` }),
      t("story.left_item", { item: item("rope") }), t("story.hunger_one", { step: 2 }),
      t("story.item_used", { step: 2, item: item("rope") }), t("story.item_spent"),
      t("scene.lost_item", { item: item("knife") }), t("scene.new_light", { item: item("torch") }), t("scene.shows_chances"),
      `${t("story.item_used", { step: 2, item: item("torch") })}\n  ${t("scene.becomes", { item: item("knife") })}\n\n`,
      t("story.change", { resource: t("resource.health"), amount: "+35", before: 110, after: 145 }),
      t("story.change", { resource: t("stat.strength"), amount: "−2", before: 5, after: 3 }), `Ouch (${language})`,
      t("story.exit", { step: 2 }), t("death.starved"),
      t("story.summary", { steps: 2, events: 1 }),
    ]) assert.ok(story.includes(text), text);
    for (const text of ["It is quiet", "Fled", "Glug", "Burp"]) assert.ok(!story.includes(text), text);
    // The risk is only shown while choosing.
    assert.ok(!story.includes(t("risk.risky")));
    // A missing text would show its key; a missing value, its braces or "undefined".
    assert.doesNotMatch(story, /[{}]|undefined|\b(story|event|item|trait|stat|scene|resource|risk|death|gender)\.\w/);
  }
});

test("the story of a character without a name uses the default one", () => {
  const journal = new Journal(10);
  journal.add("created", { name: "", gender: "other", stats: {}, traits: [], items: [], resources: {} });
  const character = { name: "", belongings: [], health: 1, sanity: 1, food: 1, gold: 0, isDead: false };
  setLanguage("en");
  const story = writeStory(journal, character, "today");
  assert.ok(story.startsWith(t("story.title")));
  assert.ok(story.includes("Name: Protagonist\n"));
  assert.ok(story.includes(t("story.gender", { gender: "Other" })));
});

test("the texts of an event can name the item it is about", () => {
  addContentTexts({
    items: [], traits: [], events: [{
      id: "deal",
      text: both("They want your {item}"),
      options: [{ id: "trade", label: both("Give the {item}"), result: { text: both("Bye, {item}") } }],
    }],
  });
  const journal = new Journal(10);
  const item = { id: "knife", variation: -1 };
  journal.add("event", {
    event: "deal", item, textVariant: 0, offers: [{ id: "trade", item, risk: null, variant: 0 }],
    chosen: 0, outcome: "result", outcomeVariant: 0, changes: [], lostItem: item, foundItem: null,
  });
  setLanguage("en");
  const character = { belongings: [], health: 1, sanity: 1, food: 1, gold: 0, isDead: false };
  const story = writeStory(journal, character, "today");
  for (const start of ["They want your", "- Give the", "Bye,"]) {
    assert.ok(story.includes(`${start} the knife (en) −1 (en)`), `${start}\n${story}`);
  }
});

test("what is left behind out of an event is told", () => {
  setLanguage("es");
  const journal = new Journal(10);
  journal.add("items_left", { items: [{ id: "rope", variation: 0 }, { id: "knife", variation: 1 }] });
  const character = { name: "", health: 1, sanity: 1, food: 1, gold: 0, belongings: [] };
  const story = writeStory(journal, character, "");
  for (const name of ["the rope (es)", "the knife (es) +1"]) {
    assert.ok(story.includes(t("story.left_item", { item: name })));
  }
});
