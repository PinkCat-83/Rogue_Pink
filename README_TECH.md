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
  The folder tells where it happens: `corridor/`, `room/`, `both/` (either of them) or
  `floor_change/` (always one of these when going down).
- `content/traits.json`: what traits are called and do. See [Adding a trait](#adding-a-trait).
- `content/items/`: one JSON file per item, with its texts and what it does, listed in `index.json`.
  An item with a `slot` (one of `jewel_slots`) is a jewel and is worn; the rest take up inventory room.
- `content/loot.json`: predefined loots that events can share.
- `content/images/`: the PNG images of the map, the events and the items, in `icons/` (what is seen
  on the map), `objects/`, `characters/` and `landscapes/`, and listed in `index.json`.
- `content/music/`: the music, with its author and license in `autoria.txt`.
- `content/interface.json`: texts of buttons, messages and the story.

Numbers to balance the game, in `content/settings/`:

- `character.json`: starting values, points to share out, slots and starting items.
- `rules.json`: the die, the words that describe the risk of an option and how often food goes
  into the story, which floor is the last and how often items of each tier are found.
- `floor_01.json`: settings to generate the floors. Every floor uses them for now.
- `exploration.json`: fog of the play mode. One darkness value per tile of distance,
  from 0 (clear) to 1 (black).

Code:

- `js/core/`: game rules. Knows nothing about the screen, so it can be ported to Godot.
- `js/ui/`: canvas drawing, texts and settings form.
- `js/main.js`: connects both.

## Languages

Every text holds all its languages in the same place: `{ "es": "Hola", "en": "Hello" }`.
If a translation is missing, the game shows the Spanish text, and `npm test` points it out.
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

## Adding an event

1. Create `content/events/<place>/<id>.json`; copying another event is the easiest way. It needs a
   `do_nothing` option plus 1 to 5 others, or more if they are
   [drawn](#which-options-are-offered). The event has a `text`, each option a `label` and each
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
one of 8x8 in `content/images/icons/`. Without it, a question mark is seen. With `"icon": "none"`,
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
its options cannot have `requires.tag`. `merchant_trade.json` is an example.

### Which options are offered

An event may have an attribute option for each stat, besides its specific options. It is marked with
`"attribute_option": true` and its stat is the one of its `roll`, which it must have. There can only
be one for each stat, and it cannot have `requires`:

```json
{ "id": "kick_door", "attribute_option": true, "roll": { "stat": "strength", "difficulty": 8 } }
```

With `"active": false`, an attribute option is turned off: it is kept in the file, but the game does
not use it. The boxes of the event in the editor turn each one on and off.

If an event has any attribute option turned on, its options are drawn each time it appears. The player
is offered `do_nothing`, 2 attribute options and 2 specific ones, or as many as there are:

- What requires an item or gold that the character does not have is left out before the draw.
- An option whose `requires.tag` is carried always comes out and takes one of the 2 specific places.
  With items for more than 2 options, those 2 are drawn among them. Having enough gold for
  `requires.gold` only lets an option into the draw.
- A persistent event is drawn only once, so coming back does not change its options. Only what the
  character carries does: an option comes out when its item is brought and, if an item or gold is
  missing, the next one of the draw takes its place.

An event without attribute options turned on offers all of its options, which can be up to 5.
The numbers of options are at the top of `js/core/events.js`.

### Options, rolls and outcomes

The options are shown in a random order each time, with `do_nothing` always the first. Next to each
one with a `roll`, a word tells its risk, unless the player turns it off on the title screen; the
browser remembers it. It comes from the real chance of success, with every bonus and the floor
included. The lowest chance of each level is its `min_chance`, in `risk_levels` of
`content/settings/rules.json`, and its word is `risk.<id>` in `content/interface.json`:

| Level | Chance |
| --- | --- |
| `nearly_impossible` | 10% |
| `desperate` | 20-30% |
| `risky` | 40-60% |
| `favorable` | 70-80% |
| `confident` | 90% |

An option may have:

- `requires.tag`: hidden unless the character carries an item with that tag. If several fit,
  one is picked at random.
- `requires.gold`: hidden unless the character has that much gold. Its text can use `{gold}`.
  It is not charged by itself: the outcome has to take it, such as `"gold": -5`.
- `roll`: die of 10 + stat + trait and item bonuses, against `difficulty`, which is the one on
  the `min_floor` of the event. It goes up by 1 on the next floor and by 1 more every 2 floors
  after that (`floors_per_extra_difficulty`, in `content/settings/rules.json`), but never by more
  than 5 in total (`max_extra_difficulty`). With a `min_floor` of 1, it goes up on floors 2, 4, 6,
  8 and 10, so a difficulty of 8 ends up as 13. A 1 always fails and a 10 always succeeds.
  Then it needs `success` and `failure`; without `roll`, `result`.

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
its category is found. They are the same categories as in `requires.tag`: `sharp`, `holy`,
`tool`, `rope`, `food`, `fire`, `jewel` and `potion`. To add one, write it in the `tags` of an item.

The `tier` of an item is a number, 1 if missing; the higher, the rarer. `"tiers": [2]`
gives only tier 2 and `"tiers": [1, 2]` either of them; without `tiers`, all of them. The
`weight` of each tier tells how often its items come out: with 100 and 10, ten times as often. The weights and the names of the tiers, which the game does not show yet,
are in `tiers`, in `content/settings/rules.json`.

An item with a `bonus` may be found better or worse than usual, such as "rusty knife +1". How
often is told by the weights in `item_variations`, in the same file. The `description` of an
item, which is optional, is shown with its effects when the mouse is over it.

## Adding an item

1. Create `content/items/<id>.json`; copying another item is the easiest way. Its `id` has to be
   the name of the file.
2. Double-click `content/items/_build_index.py`, which writes its name in `content/items/index.json`.
3. Run `npm test`.

As with events, a file whose name starts with `_` is a draft: the game does not use it. The editor,
`_tools/editor.pyw`, updates the index by itself and has a table to compare the items.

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

A new kind of effect needs its rule in `js/core/` and its text in `effectLines`, in
`js/ui/item-texts.js`.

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

Each time takes one of its `max_uses`, the same ones that events use up; without `max_uses`, the
item is gone the first time. It is not spent when everything it gives is already full. The story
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

## Images

The title screen uses `title.png`, a landscape of 160x90. It is optional: without it,
a corridor of the dungeon is drawn. It covers the whole screen, so on a tall one, such as a phone,
only its center is seen.

They are the PNG files of `content/images/`. Replace a file to change an image; the page has to be
loaded again to see it. The `sprite` of an event or an item is the name of its image without the
extension: `"sprite": "chest"` is `chest.png`. It is optional. The map uses `start` (the character),
`exit`, `event` and `obstacle`, and the end of the adventure, `tombstone`.

Images are found by their name, so they can be moved to another folder without changing any `sprite`,
but two of them cannot have the same name. Their paths are in `content/images/index.json`. The editor
updates it when it is opened, when coming back to it and when an image is chosen; without the
editor, double-click `content/images/_build_index.py`. Both point out repeated names. An image that
is not where the index says is also looked for in the four folders and in `content/images/` itself.

| Folder | Size | Also |
| --- | --- | --- |
| `icons/` | 8x8 | |
| `objects/` | 8x8 | 16x8, 8x16 |
| `characters/` | 32x32 | 64x32, 32x64 |
| `landscapes/` | 160x90 | |

Any other size works too, and an image is never cropped or distorted.

On a screen more than 820 pixels wide, the window of an event with a landscape or a character has two
columns: the image with the text under it, and the choices to their right. A landscape is shown at
960x540, and the shortest side of a character at 256 pixels. If the screen is too small for that, they
are shown as large as they fit. Any image in `characters/` or `landscapes/` gets the two columns,
even one of 8x8, and so does one of their size, as told below, in any other folder.

Objects have a single column on any screen: the image, the text and the choices. On one more than 820
pixels wide, their shortest side is shown at 256 pixels, or less, but not under 128, if the choices
would not fit.

On a narrower screen, such as a phone, every image has a single column. There, only the size of the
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

### Making a landscape or a character

`_tools/landscape_converter.pyw` turns any image (PNG, JPG, WebP...) into a landscape or a character:
the part chosen with the mouse, reduced to its size and with the 16 standard colors of EGA. It saves it
in `content/images/landscapes/` or `content/images/characters/` and updates the index; if it replaces an
image, it copies the old one to `_backups`. It needs Pillow and offers to install it.

It has a tab for each kind. Characters can be 32x32, 64x32 or 32x64 and are saved with a transparent
background, because the game draws them over its window. The background is what looks like the colors
at the top and the sides of the image. Sizes and first settings are in `_tools/converter_files/kinds.py`.

Its shadow points make hard shadows: each one darkens the tones below a level of light, by the
strength it is given. The tones lighter than every point do not change.

Its lights, put with the mouse on the result, brighten a circle and leave the rest darker. What they
reach gets out of the shadows. The last settings used, but not the lights, are kept in
`_tools/converter_files/last_settings.json`.
