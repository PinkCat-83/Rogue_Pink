# Rogue Pink: technical details

How to run the game, how it is organized and how to add content. For what the game is about, see
[README.md](README.md).

It is a browser game. The page opens as the player sees it: a title screen, character creation and
a new map for every game.

- Run: `npm start` (or `python -m http.server 8000`), then open http://localhost:8000.
  A local server is needed because browsers do not let a page read JSON files directly from disk.
- Developer mode: add `?dev` to the address, as in http://localhost:8000/?dev. It has the floor
  generator, step by step, with its seed and settings, and can show the whole map. What is tried
  there does not change the game of the players. In the published version, which does not receive
  `?dev`, add `#dev` instead; it also works everywhere else.
- Test: `npm test` (Node.js 22 or newer). It generates 5000 floors and checks the rules.

## Folders

What the player reads and finds:

- `content/events/`: one JSON file per event, with its rules and texts, listed in `index.json`.
  The folder tells where it happens: `corridor/`, `room/`, `both/` (either of them),
  `floor_change/` (always one of these when going down) or `chained/` (only when
  [another event starts it](#events-that-start-other-events)).
- `content/traits.json`: what traits are called and do. See [Adding a trait](#adding-a-trait).
- `content/items/`: one JSON file per item, with its texts and what it does, listed in `index.json`.
  An item with `"slot": "light"` is a [light source](#light-sources), and one with `"slot": "backpack"`, a
  [backpack](#backpacks); one with any other `slot` (one of
  `jewel_slots`) is a jewel and is worn. The rest take up inventory room.
- `content/loot.json`: predefined loots that events can share.
- `content/images/`: the PNG images of the map, the events and the items, always in one of five
  folders, `icons/` (items), `map_icons/` (only for the map), `landscapes/` (events),
  `tiles/` (walls, floor and obstacles) and `playable_characters/` (views of the character on the map), and listed in `index.json`.
- `content/music/`: the music, with its author and license in `autoria.txt`.
- `content/interface.json`: texts of buttons, messages and the story.

Numbers to balance the game, in `content/settings/`:

- `character.json`: starting values, points to share out, slots, starting items and the
  [limit of the light](#light-sources).
- `character_colors.json`: the [colors of the character](#colors-of-the-character).
- `rules.json`: the die, the words that describe the risk of an option and how often food goes
  into the story, which floor is the last and how often items of each tier are found.
- `floor_01.json`: settings to generate the floors. Every floor uses them for now.
- `floor_tiles.json`: images of the [walls and the floor](#walls-and-floor) of each floor.
- `exploration.json`: fog of the play mode. One darkness value per tile of distance,
  from 0 (clear) to 1 (black). `shadow_darkness` and
  `character_shadow_darkness` are how dark the [shadows](#shadows) are.

Code:

- `js/core/`: game rules. Knows nothing about the screen, so it can be ported to Godot.
- `js/ui/`: canvas drawing, texts and settings form.
- `js/main.js`: connects both.
- `event-tester.html`, with `js/event-tester.js`, `css/event-tester.css` and `content/event_tester.json` (its texts):
  the [event tester](#trying-an-event). The game does not need them.

## Languages

Every text holds all its languages in the same place: `{ "es": "Hola", "en": "Hello" }`.
If a translation is missing, the game shows the Spanish text.
`npm test` points it out in the texts of the interface and the traits, but not in the events and the items:
the editor only writes those in Spanish, and their translations are made apart. It neither shows nor changes
the translations that a text already has, so they have to be looked at again if the Spanish text changes.
Any text of an event can also be a list, and one of them is picked at random each time:

```json
"text": [
  { "es": "Un zombi te corta el paso.", "en": "A zombie blocks your way." },
  { "es": "Algo se arrastra hacia ti.", "en": "Something crawls towards you." }
]
```

To add a language, add it to `LANGUAGES` in `js/ui/i18n.js` and to each text.

## The story of an adventure

`js/core/journal.js` records every event, choice and change as ids and numbers, and
`js/ui/story.js` turns them into a text, in the current language, that the player can read,
copy or save as a file. A new kind of entry needs a writer in `story.js`.

The name and the gender chosen when creating the character are only for the story. Without a name,
it is the one of `creator.default_name`, in `content/interface.json`. They are not tags: events and items cannot ask for them.

## The saved game

There is one, in the `localStorage` of the browser, which is separate for each address: a game saved at
`localhost:8000` is not seen at another port or in the published version. It is saved after each step, item,
event and floor (`saveGame`, in `js/main.js`), and erased the moment the character dies. An event in progress is not
saved: closing the page then goes back to the step before it. Developer mode neither saves nor erases it.

`js/core/saved-game.js` turns the adventure into plain data and back, and `js/ui/game-storage.js` keeps it in the
browser. Items, traits and events are kept as ids, so changing their files also changes them in a saved
game, and the ones that are deleted disappear from it. The floor is kept as its seed and its settings; if the
generator changes and makes a different one, that floor starts again. After a change that makes the
saved games useless, raise `SAVE_VERSION`: the old ones are ignored.

## Adding an event

1. Create `content/events/<place>/<id>.json`; copying another event is the easiest way. It needs a
   `do_nothing` option, an [attribute option for each stat](#which-options-are-offered) and, if
   wanted, any number of specific ones. The event has a `text`, each option a `label` and each
   outcome its own `text`.
2. Add the id to its place in `content/events/index.json`.
3. Run `npm test`: it reports mistakes and missing texts.

`min_floor` is the first floor where the event can appear and `max_floor`, which is optional,
the last one: with 1 and 3, only on floors 1 to 3. For a `floor_change` event, it is the floor
that the character leaves. `npm test` points out any floor left without events for a place.

With `"persistent_event": true`, the event stays on its tile and happens every time the
character steps there. Without it, or with `false`, it happens once and disappears.
An outcome of a persistent event with `"removes_event": true` removes it from the map for good,
and no other event takes its place. The outcomes without it leave the event where it is.

`icon` is how the event is seen on the map: the name of any image, such as `"icon": "chest"`, best
one of 8x8 in `content/images/map_icons/`. Without it, a question mark is seen. With `"icon": "none"`,
nothing is: the player only finds out by stepping there, and a walk to a clicked tile does not go
around it until then. The icon has nothing to do with `sprite`, the image in the window of the
event. A `floor_change` event is not on the map, so it needs none.

Which event waits on a tile is decided when the light reaches it, so the icon is always the one of
the event that will happen. If the character loses the item it was about, another one takes its place.

With `"picks_item": "any"`, the event is about an item of the inventory, picked at random; with a
category, such as `"picks_item": "sharp"`, about one of that category. `{item}` is its name in the
event, the labels and the outcomes, and `lose_item_chance` tells how often it is lost. The event
does not use it: it neither helps with rolls nor wears out. If it is traded, `gain_item` never
gives another one like it. The event does not appear when the character carries none that fits, and
its options cannot use another one, neither with `requires.tag` nor with `with_item`. `merchant_trade.json` is an example.

### Trying an event

`event-tester.html`, next to `index.html` and with the same server, shows any event in the window of the game, with
the items, the floor, the resources and the stats chosen there. It can also show every possible option at once and
make all the rolls succeed or fail.

- The list comes from the folders of `content/events/`, so it includes the drafts (files whose name starts with `_`)
  and the events that are not in `index.json` yet. If the server does not list folders, it comes from `index.json`.
- The files are read again when coming back to the page and each time that an event is shown.
- An event with mistakes does not stop the page, as it would stop the game: the page tells them.
- It keeps what was chosen in its own place in the browser. It does not read or change the saved game.
- The events are played by `js/ui/event-player.js`, in the game and in the tester, so a change there is seen in both.

### Events that start other events

Any outcome can start another event, by its id. It begins when the player presses "Continue", in the
same window, after the consequences of the outcome:

```json
"failure": { "text": { "es": "El ruido despierta a algo.", "en": "The noise wakes something up." }, "starts_event": "zombie_attack" }
```

- It can be any event, whatever its place and its floors. The ones in the folder `chained/` never
  appear by themselves, so they are for what only makes sense after something else.
- Nothing starts if the character dies, or if the event is about an item (`picks_item`) and none that
  fits is carried.
- Its difficulty is the one of the current floor, and never lower than what its file says.
- It does not count as seen, so it can still appear by itself later.
- A persistent event that is started stays on the tile, instead of the one that started it. One that is
  not leaves the tile as it was, and its `"removes_event": true` removes the persistent event that began it all.
- An event can start itself, or one that leads back to it. There has to be a way out through some
  option without `requires`; if there is none, the game and `npm test` point it out.

### Which options are offered

Every event has an attribute option for each stat, besides `do_nothing` and its specific options. It is
marked with `"attribute_option": true` and its stat is the one of its `roll`. It cannot have `requires`.
In `with_item`, it has what happens with an item of each category that it admits:

```json
{
  "id": "use_fists", "attribute_option": true, "roll": { "stat": "strength", "difficulty": 9 },
  "label": {}, "success": {}, "failure": {},
  "with_item": [{ "id": "use_blade", "tag": "sharp", "difficulty": 8, "label": {}, "success": {}, "failure": {} }]
}
```

Each one in `with_item` has its own `id`, which no other option of the event can have, its texts and its
outcomes. `difficulty` is optional: without it, it is the one of the attribute. The event decides what an item
is for, so the same knife can be for strength in one and for agility in another.

Each time an event appears, the player is offered:

- `do_nothing`, always.
- Every attribute option that can use an item that is carried, once for each category that fits. With
  several items of that category, the player chooses one after picking the option, or goes back.
- Of the other attributes, without item: 2 at random or, if there are already 2 or more options with an item, 1.
- 2 specific options at random, among the ones whose item or gold (`requires`) the character has. They can
  roll the same stat as the others.

A persistent event is drawn only once, so coming back only changes its options if what the character
carries has changed. The numbers of options are at the top of `js/core/events.js`.

An attribute option comes out only when its `label` and the `text` of its `success` and its `failure` are
written, and the same goes for each one in `with_item`. So an event can be played before it is finished:
the editor and `npm test` tell which attributes are left, and it is not a mistake.

### Options, rolls and outcomes

The options are shown in a random order each time, with `do_nothing` always the first. Next to each
one with a `roll`, a word tells its risk, unless the player turns it off on the title screen; the
browser remembers it. It comes from the real chance of success, with every bonus and the floor
included. When several items fit, it is a range, and each item tells its own. The lowest chance of each level is its `min_chance`, in `risk_levels` of
`content/settings/rules.json`, and its word is `risk.<id>` in `content/interface.json`. Some
[items](#usable-items) show the real chance instead:

| Level | Chance |
| --- | --- |
| `nearly_impossible` | 10% |
| `desperate` | 20-30% |
| `risky` | 40-60% |
| `favorable` | 70-80% |
| `confident` | 90% |

An option may have:

- `requires.tag`, only in a specific option: hidden unless the character carries an item with that tag. If
  several fit, the player chooses one. With `"tag": "any"`, it is any item that is carried, whatever its category:
  the inventory, the light source, the backpack and the jewels that are worn. The player always chooses which one,
  even with a single item, and can go back. With `"lose_item_chance": 1` in the outcome, it is a way to get rid of an
  item, as in `recycling.json`. In `picks_item`, instead, `"any"` is one of the inventory, picked at random.
- `requires.gold`, only in a specific option: hidden unless the character has that much gold. Its text can use `{gold}`.
  It is not charged by itself: the outcome has to take it, such as `"gold": -5`.
- `roll`: die of 10 + stat + trait and item bonuses, against `difficulty`, which is the one on
  the `min_floor` of the event. It goes up by 1 on the next floor and by 1 more every 2 floors
  after that (`floors_per_extra_difficulty`, in `content/settings/rules.json`), but never by more
  than 5 in total (`max_extra_difficulty`). With a `min_floor` of 1, it goes up on floors 2, 4, 6,
  8 and 10, so a difficulty of 8 ends up as 13. A 1 always fails and a 10 always succeeds.
  Then it needs `success` and `failure`; without `roll`, `result`.
  The side panel of the editor shows this formula and the chances of any difficulty on every floor, for
  a stat and bonuses that are only to try. It reads `rules.json`, but `_tools/editor_files/chances.py`
  repeats how `js/core/events.js` works them out, so a change in one goes in both.

Outcomes may change `health`, `sanity`, `food`, `gold`, `light` and any stat, such as `strength`,
by a number or by a random amount in a range, such as `"food": [5, 15]`. A change in a stat lasts
for the rest of the adventure: it never goes below 0, but it can go over the 5 of the character
creation. They may also set `lose_item_chance`, from 0 to 1.
`health`, `sanity`, `food` and `light` never go over their starting value, unless
`character.json` sets another maximum, such as `"max_food": 500`, or a trait raises it; items can add `light_radius`. An item with
`max_uses` always disappears after its last use. `{item}` in a label or an outcome is the name of
the item that is used.

`gain_item` is a list of what can be found; one entry is picked, all equally likely. An entry
can be a category, a category of some tiers or a single item:

```json
"gain_item": [{ "tag": "sharp" }, { "tag": "tool", "tiers": [1, 2] }, "torch"]
```

A category gives any item that has it in its `tags`, so a new item shows up by itself wherever
its category is found. They are the same categories as in `requires.tag` and `with_item`: `sharp`, `blunt`, `holy`,
`tool`, `rope`, `food`, `light`, `fire`, `jewel`, `potion`, `book`, `wearable`, `cursed` and `key`. To add one, write it in the `tags` of an
item, and its name for the player as `category.<tag>` in `content/interface.json`. The tooltip of an
item shows it at its top right corner.

An entry with a category, or some of its tiers, that no item matches yet is not a mistake: the game
skips it and picks among the others, and nothing is found if none is left. The editor warns about it.
A single item that does not exist is a mistake, and the game does not start.

The `tier` of an item is a number, 1 if missing; the higher, the rarer. `"tiers": [2]`
gives only tier 2 and `"tiers": [1, 2]` either of them; without `tiers`, all of them. The
`weight` of each tier tells how often its items come out: with 100 and 10, ten times as often. The weights and the names of the tiers, which the game does not show yet,
are in `tiers`, in `content/settings/rules.json`.

An item with `"only_by_name": true` never comes out of a category, not even with a key that
[raises the tier](#keys). It is for special items: it is only found where it is named, in the `gain_item` of an event or a
loot, in the `becomes` of [another item](#usable-items) or in `starting_items`. Once it is carried, it works like any
other of its categories. In the editor it is the box "No aparece en botines".

An item with a `bonus` may be found better or worse than usual, such as "rusty knife +1". How
often is told by the weights in `item_variations`, in the same file. The `description` of an
item, which is optional, is shown with its effects when the mouse is over it.

## Adding an item

1. Create `content/items/<id>.json`; copying another item is the easiest way. Its `id` has to be
   the name of the file.
2. Double-click `content/items/_build_index.py`, which writes its name in `content/items/index.json`.
3. Run `npm test`.

As with events, a file whose name starts with `_` is a draft: the game does not use it. The editor,
`_tools/editor.pyw`, updates the index by itself and has a table to compare the items. Its list groups them by category: an item
with several is in each of them, and it is the same item in all.

### Light sources

They have `"slot": "light"`, the category `light` and, usually, `"effects": { "light_radius": 1 }`, which is how many tiles further the
character sees. There is room for a single one, apart from the inventory. When another one is found, the player
chooses which one to leave, even if they are the same.

- The first one is the torch, in `starting_items` of `content/settings/character.json`.
- Some items take light away, with a negative `light_radius`. The character never sees less than its own tile, and it
  can always walk to the ones at its sides.
- The character never sees further than `max_light_radius` tiles, 6, in `content/settings/character.json`. It is the limit
  of the total: `darkness_by_distance`, the light source, the jewels, the traits and anything else. What goes over it does
  nothing, but it is not lost: it counts again if another light is gone. Without `max_light_radius`, there is no limit.
- The ones that burn, such as the torch, also have the category `fire`. An event that gives any light uses `light`, and
  one that needs a flame, `fire`.
- Events can use it and take it away by its category, `light` or `fire`, like an item of the inventory. Without it,
  the character sees as far as `darkness_by_distance` tells, in `content/settings/exploration.json`.
- `"picks_item": "any"` never picks it; a category, such as `"picks_item": "fire"`, does.
- A game saved when the torch was in the inventory moves it to its place. If there were several, it keeps the one
  with the most uses left.

### Backpacks

They have `"slot": "backpack"`, the category `wearable` and, usually, `"effects": { "inventory_slots": 2 }`, which is
how many more items fit. There is room for a single one, apart from the inventory, so it takes up none of it: with 2,
there is room for 2 more. They can have any other effect, such as `"roll_bonus": { "agility": -1 }`.

- The character starts without one. To start with one, add it to `starting_items`, in any order.
- When another one is found, the player chooses which one to leave, and is told how many items will not fit.
- With more items than fit, because the backpack was changed or lost, they are all still carried (`extraItems`, in
  `js/core/character.js`) and the game asks what to leave or use until they fit (`leaveExtraItems`, in
  `js/ui/event-player.js`). It asks after an event, after using an item and when going on with a saved game, which
  may have a backpack that was changed or deleted since then. What is left is told in the story.
- Events can take it away by its category, `wearable`. `"picks_item": "any"` never picks it.
- In the event tester, taking off the backpack leaves the items chosen, such as 7 of 5, so this can be tried.

### Keys

They have the category `key` and their own chance to open, which is a percentage:

```json
"max_uses": 1, "open_chance": 75, "found_tier_bonus": 1
```

- In any option with a `roll` that uses an item with `open_chance`, this chance replaces the roll: neither the stat
  nor the difficulty nor the floor count. Each attempt takes one of its `max_uses`, whether it opens or not.
- In an event, a specific option with `"requires": { "tag": "key" }, "roll": {}`, its `success` and its `failure` uses
  one. The `roll` needs neither `stat` nor `difficulty` if all the items of the category have `open_chance`. Without
  `roll`, the key always opens.
- A category `key` in the `with_item` of an attribute option works the same.
- With `found_tier_bonus`, what an outcome or its `loot` gives by category is changed for another item of the same
  category, that many tiers higher. If there is none, it is of the closest tier under that one, or the same item.
  It changes neither the single items, such as `"torch"`, nor the gold and the other resources. It does nothing
  in a `failure`.

### Items with a random stat

So that the same jewel is not always the same choice, an item can raise a stat drawn when it is found. All
the ones in `stats` are equally likely, and `amount` is always the same:

```json
"effects": { "random_roll_bonus": { "amount": 1, "stats": ["luck", "strength", "agility"] } }
```

- With `"other_amount"` next to `amount`, a second stat, always a different one, is drawn from the same list and
  changes by that amount: `{ "amount": 2, "other_amount": 1, ... }` raises two, and with `-1` it lowers the second
  one. Then `amount` has to be over 0 and `stats` has to have two or more.
- If both go up, the name tells the two: "ebony ring of luck and strength". The one that goes down is only told in
  the details of the item.
- The stat is added to its name, as `item.with_stat` of `content/interface.json` tells: "copper ring of luck".
  So the `name` of the item should not tell one, nor its `description` hint at it.
- It is kept in the saved game and in the story as `stat`, next to the `variation`, and the second one as
  `otherStat`, or `loweredStat` if it goes down. The amount is not, so changing it in
  the file also changes it in a saved game.
- An item kept without its stat has the first one of `stats`. It happens in `starting_items`, where nothing is
  drawn, and in the games saved before the stats were drawn: the first one of the older jewels is the one
  that they used to raise. The editor keeps the order of the list.
- In the editor, a new jewel starts with all the stats marked and an amount of 1. In the event tester, the stat
  is chosen under each jewel.

## Adding a trait

Copy one in `content/traits.json` and change its `id`, which cannot be repeated, its texts and its
`effects`. The game writes the benefit, such as "+2 to strength rolls", from the `effects`, in every
language, so the `description` does not have to tell it. Items can have the same effects:

- `"roll_bonus": { "strength": 2 }`: added to the rolls of a stat.
- `"max_bonus": { "health": 25 }`: added to the maximum of `health`, `sanity`, `food` or `light`.
  With a trait, what starts at its maximum also starts at the new one.
- `"event_food_saving": 10`: events that take food take 10 less, but always at least 1. Steps are not
  events, so they take the same.
- `"inventory_slots": 1`, `"light_radius": 1` and `"min_light_radius": 1`.
- `"random_roll_bonus"`, only in items. See [Items with a random stat](#items-with-a-random-stat).

A new kind of effect needs its rule in `js/core/` and its text in `effectLines`, in
`js/ui/item-texts.js`.

## The stats panel

The first section of the character sheet (`js/ui/character-sheet.js`) shows the totals of each stat and of the light,
with the traits and everything that is carried. The tooltip tells where each total comes from (`contributions`, in
`js/core/character.js`). The `bonus` of an item is not there, because it only counts in the rolls that use that item.

Only the light has a limit, and "MAX" is shown next to it when it is reached. Stats have none while playing: the 5 of
`max_per_stat` is only for creating the character.

## Usable items

An item with `usable` can be used while exploring, by right-clicking it in the inventory or, on a
touch screen, with its "Use" button. It can also be used when a found item does not fit, whether it is
the found one or a carried one: if that spends it, there is room without leaving anything behind. It
gives or takes the same resources and stats as an event, by a number or a range:

```json
"usable": { "health": [30, 40] }
```

It can also be a list of results, as in a predefined loot. Only one happens, `chance` is a
percentage and, if they add up to less than 100, the rest of the times there is nothing. The
player is only told "Unknown effect" before using it:

```json
"usable": [
  { "chance": 40, "strength": 1 },
  { "chance": 20, "text": { "es": "Es veneno.", "en": "It is poison." }, "health": [-70, -40] }
]
```

A result, or a single effect, may have a `text`, which is shown in a window. Like the ones of
the events, it can be a list to pick from.

Besides resources and stats, a result or a single effect can have these, which events and loots cannot:

- `"random_stats": { "raise": 2, "lower": 1 }`: a stat drawn at random goes up by 2, and a different one goes
  down by 1. It can have only one of the two. The one that goes down is drawn among the ones over 0.
- `"replaces_light": "torch"`: the light source that is carried is gone, and a new one with that id takes its
  place. Without any, it is received too. It has to be an item with `"slot": "light"`.
- `"becomes": "nailed_stick"`: the item turns into that one. It is gone, even with uses left, and the new one takes
  its place, with its usual `bonus` and, if it has a [random stat](#items-with-a-random-stat), one drawn then. If the
  new one goes to another place, such as a jewel, and there is no room, the player chooses what to leave.
- `"shows_chances": true`: for the rest of the adventure, each option shows its real chance of success instead
  of the word of its risk. It is `seesChances` in the character, and it is saved with it. If the player
  turned the risk off on the title screen, nothing is shown.

Only one result happens, so what always has to happen goes in all of them:

```json
"usable": [
  { "chance": 75, "random_stats": { "raise": 2, "lower": 1 }, "replaces_light": "torch" },
  { "chance": 25, "random_stats": { "raise": 1, "lower": 1 }, "replaces_light": "torch" }
]
```

When the use may fail, as in `[{ "chance": 80, "becomes": "nailed_stick" }]`, the rest of the times only takes one of
the uses. With `"spent_on_use": true`, the item is gone then too.

Each time takes one of its `max_uses`, the same ones that events use up; without `max_uses`, the
item is gone the first time. With `"spent_on_use": true`, next to `usable`, each event still takes one
of its `max_uses`, but using it from the inventory spends them all and the item is gone. In the editor it
is the box "Se gasta entero al usarlo". An item is not spent when everything it gives is already full. The story
tells each use. The rules are in `js/core/item-use.js`.

## Predefined loot

`content/loot.json` holds loots that any event can use by name, with `"loot": "loot_1"` in an
outcome instead of `gain_item`:

```json
"loot_1": [
  { "chance": 70, "food": [5, 15] },
  { "chance": 30, "gain_item": [{ "tag": "tool", "tiers": [2] }, { "tag": "sharp", "tiers": [1] }] }
]
```

Only one of its results happens. `chance` is a percentage; if they add up to less than 100, the
rest of the times there is nothing. Results accept the same resources, stats and `gain_item` as an
outcome, and are added to what the outcome gives by itself.

`loot_tier_1` to `loot_tier_4` give an item of that tier. Each one lists all the categories, all as likely, and skips
the ones without items of that tier. A new category has to be added to the four of them. No event uses them yet.

Events do not repeat until all the ones for that floor have appeared.

## Music

"Alone in the Chamber" plays on the title screen and while creating the character, and "Moody
Dungeon" while exploring. The music stops the moment the character dies, and there is silence until
the player goes back to the title or starts another game. The generator of developer mode has none.

Tracks and starting volume, 20%, are at the top of `js/ui/music.js`. The slider changes the volume and
the speaker button turns the music off; the browser remembers both. Browsers allow no sound until the player presses something, so the music starts
with the first click or key. If a file is missing, the game goes on without it.

The license of the music requires its credit on the title screen: the `credits.*` texts of
`content/interface.json`. Keep it in any version of the game that has this music.

## Moving on a phone

On a screen without a mouse, or up to 820 pixels wide, the character walks
where the player taps, and the tiles in sight where it can walk are lit up. They come from
`Exploration.reachable` and are drawn by `drawWay`, in `js/ui/map-view.js`, with its colors at the top.
An event without an icon is lit up like any other tile, so it is not given away.

## Double click

A double click does nothing of its own: it neither selects texts nor, on a touch screen, zooms in. It counts
as two clicks, so buttons can be pressed fast, except the choices of an event, which ignore clicks for the
first 0.35 seconds (`appear`, in `css/style.css`). The fields to write in, the lists and the sliders work as
in any page. It is in `js/ui/double-click.js`, and the zoom in `touch-action`, at the top of
`css/style.css`.

## Images

The title screen uses `title.png`, a landscape of 160x90. It is optional: without it,
a corridor of the dungeon is drawn. It covers the whole screen, so on a tall one, such as a phone,
only its center is seen.

They are the PNG files of `content/images/`. Replace a file to change an image; the page has to be
loaded again to see it. The `sprite` of an event or an item is the name of its image without the
extension: `"sprite": "chest"` is `chest.png`. It is optional. The map uses the [views of the
character](#views-of-the-character), `exit`, `event` and `obstacle-1`, and the end of the adventure, `tombstone`.

An event without a `sprite`, with the question mark (`event`) as its `sprite`, or whose image is missing
shows the default picture: `content/images/landscapes/default_event.png`, of 160x90. That file is optional.

Images are always in one of these five folders:

| Folder | Size | What for |
| --- | --- | --- |
| `icons/` | 8x8 | The items, in the inventory and wherever else they are seen |
| `map_icons/` | 8x8 | What is only meant to be seen on the map, such as `exit` and `event`, other than characters and tiles |
| `landscapes/` | 160x90 | The events, with their characters drawn in the scene, and the title screen |
| `tiles/` | 8x8 | The walls, the floor and the obstacles of the map |
| `playable_characters/` | 8x8 | The views of the character on the map |

The game finds them by their name, so two of them cannot have the same one, not even in different
folders. Their paths are in `content/images/index.json`. The editor updates it when it is opened, when
coming back to it and when an image is chosen; without the editor, double-click
`content/images/_build_index.py`, which also points out repeated names and images out of their folder.
Those are not used.

An event without a landscape yet can use an icon as its `sprite`. Any other size works too, and an image
is never cropped or distorted.

On a screen more than 820 pixels wide, the window of an event has two sides. On the left, the image, which
never moves: a landscape is shown at up to 960x540 and fills its side, and a smaller image goes in the
middle of it, with its shortest side at up to 256 pixels. On the right, a black column with the text at the
top, the items at stake, if any, and the choices at the bottom; it scrolls if they do not fit. The items at
stake are the one of `picks_item` or, without it, one for each category that the options offered would use. They
are always in one line, at up to 96 pixels: with many of them, they are smaller.

On a narrower screen, such as a phone, everything is in a single column. There, only the size of the
image matters, not its folder:

- A landscape, more than 64 pixels wide and at least 4 wide by 3 high, takes the whole width above
  the text, up to 480x270.
- A character, with a side of 32 pixels or more, is to the right of the choices. Its shortest side is
  shown at 128 pixels, or less to leave room for them. If it does not fit, it is above the text.
- An object, which is anything smaller, is above the text, with its shortest side at 128 pixels.

In the rest of the game:

- On the map an icon, whatever its size, fits in its tile. An item is shown at 32 pixels in the
  inventory and at 64 in its tooltip.

Images are enlarged a whole number of times, so their pixels are sharp and all the same size. The
ones too large for their place are reduced.

If a file is missing, the game goes on with a pink and black square instead. The browser console and
`npm test` tell which one it is.

### Views of the character

The character looks to where it walks. Its images are of 8x8, in `playable_characters/`, with its number of
three digits: `001-left.png`, `001-up.png` and `001-down.png`. The right is the left one mirrored, so it has no file.

- Only `001-left.png` is needed. Without the image for a direction, the character goes on looking the same way.
- It starts each floor looking down, and it also turns when something blocks its way.
- It hops a little in each step (`HOP_HEIGHT`, in `js/ui/map-view.js`), unless the system asks for less motion.
- The only character for now is `001` (`CHARACTER`, in `js/ui/character-views.js`).

### Colors of the character

When creating the character, the player chooses the color of its eyes, face, clothes and details, each one
with a slider. They are in `content/settings/character_colors.json`:

- `parts`: the color that each part has in the images. The game looks for exactly that color to change it, so
  every view has to use these four colors and no others, or that part will not change.
- `palette`: the colors that can be chosen, in the order of the sliders. It has to include the ones of
  `parts`, which are the ones at the start. The "Random" button picks four different ones.

The images are not modified: the game makes copies with the new colors (`paintCharacter`, in
`js/ui/character-views.js`). The colors change no rule and are not in the story.

### Walls and floor

`content/settings/floor_tiles.json` tells the images of the walls, the floor and the obstacles of each floor of
the dungeon, by its number. They are of 8x8 and in `tiles/`. The editor sets them in its tab "Configuración de piso":

```json
"1": { "wall": "wall", "extra_walls": ["wall_crack"], "floor": "floor", "extra_floors": ["floor_moss"], "obstacles": ["rubble"] }
```

- A floor that is not in the file looks like floor 1. One that is there only has its own images, without taking any from another.
- All of them are optional. Without `wall`, walls are plain white; without `floor`, the floor is green
  with bricks; without `obstacles`, they all are `obstacle-1.png` (`OBSTACLE_SPRITE`, in `js/ui/sprites.js`).
- One of the extra images is seen, at random, in 1 out of 6 places (`EXTRA_CHANCE`, in `js/ui/tiles.js`).
  It goes over the usual one, so it can have transparent parts.
- Each obstacle has one of the images of `obstacles`, at random, over the floor.
- An image fills its whole tile, so its sides have to match. What is transparent in the usual ones is black.
- The game draws a black line of 1 pixel around each group of walls, over their images, so the images do not need
  one. It is in `js/ui/wall-outline.js`.

### Shadows

While exploring, every wall with floor right under it casts a small shadow there, a rectangle. It does not depend on
where the character is. The character has its own, an oval at its feet, which stays on the floor when it hops.

- `shadow_darkness`, in `content/settings/exploration.json`, goes from 0 (no shadows) to 1 (black).
  `character_shadow_darkness` is the one of the character. They do not get darker where they overlap.
- `HEIGHT`, in `js/ui/shadows.js`, is how far down they go: 1.5 pixels of an 8x8 image. Where a wall sticks out,
  its shadow starts half a pixel inside the corner (`INSET`).
- `CHARACTER_SHADOW`, in the same file, is the place and the size of the oval, in tiles.
- Obstacles cast none.
- The ones of the walls are found once for each floor. All of them are drawn under the character, the events and the fog.

### Making a landscape

`_tools/landscape_converter.pyw` turns any image (PNG, JPG, WebP...) into a landscape: the part chosen
with the mouse, reduced to 160x90 and with the 16 standard colors of EGA. It saves it in
`content/images/landscapes/` and updates the index; if it replaces an image, it copies the old one to
`_backups`. It needs Pillow and offers to install it. Its size and first settings are in
`_tools/converter_files/kinds.py`.

Its shadow points make hard shadows: each one darkens the tones below a level of light, by the
strength it is given. The tones lighter than every point do not change.

Its lights, put with the mouse on the result, brighten a circle and leave the rest darker. What they
reach gets out of the shadows. The last settings used, but not the lights, are kept in
`_tools/converter_files/last_settings.json`.
