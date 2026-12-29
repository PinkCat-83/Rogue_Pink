# Rogue Pink

A pixel art roguelike about going down into a dungeon and living with what you decide there. No
two games are alike: the map, what you run into and what you find change every time.

The game is still in the making, and new events and items keep being added.

## The adventure

You start on the first floor, in the dark, with a rusty knife, some holy water and a health potion.
Your light reaches only a few steps around you, and the rest of the floor shows up as you walk.
Somewhere there are stairs that go down, and there are 10 floors.

Every step uses up food. When there is none left, every step takes health instead, so looking into
every corner has a price. If your health runs out, the adventure is over and the next one starts
from the beginning.

## Your character

Before going in, you decide who goes down:

- **Name and gender**, which appear in the story of your adventure.
- **Stats**: 13 points to share out among strength, agility, intelligence, charisma and luck.
- **Traits**: two of a list, such as eyes that are used to the dark or room for one more item.

If you would rather not think about it, there is a button to make a character at random.

## Events

Rooms and corridors hide events: a zombie that blocks the way, an abandoned camp with the pot still
warm, a skeleton that wants to bet, a merchant, a forgotten altar... Each one gives you several
choices, and doing nothing is always one of them, though it is not always free.

Many choices depend on a die roll, helped by your stats, your traits and what you carry. A word next
to each of them tells you how risky it is, from "Nearly impossible" to "Confident". If you would
rather work it out from what you read, turn it off on the title screen. The deeper you go, the
harder the rolls are.

Some choices only appear if you carry the right thing or have enough gold.

## Items

You can carry only a few items, so sooner or later you have to leave something behind. There are
tools, weapons, food, potions and jewels to wear. Some help in events, some can be used whenever you
want, and a few do not tell you what they do until you try them. The best ones are hard to find.

## The story of your adventure

The game writes down what happens to you: what you found, what you chose and how it ended. You can
read it as a story at any moment, copy it or save it to a file.

## How to play

- On a computer, move by clicking on the map, or with the arrow keys or WASD.
- On a phone, tap the map: the tiles where you can walk are lit up.
- Use an item by right-clicking it or, on a touch screen, with its "Use" button.
- Hold the mouse over a stat, a trait or an item to see what it does.
- The language, Spanish or English, can be changed at any moment, and so can the volume of
  the music.

The adventure is kept only while the page is open: closing it or loading it again loses it.

## How the content is kept

The game has no traditional database. Everything in it is kept in JSON files, which are plain text
files that can be opened and read with any editor.

Each event has a file of its own, and so does each item. The zombie is one file and the torch is
another, with everything about them inside: their texts in every language, their choices and what
they do. This makes the content easier to manage:

- To change something, you open its file and nothing else.
- To add an event or an item, you add a file. The rest stay as they were.
- A mistake in one file is easy to find, and going back to an earlier copy affects only that file.
- Translations are never lost in a separate place: they are next to the original text.

What is not an event or an item, such as the traits, the texts of the buttons or the numbers that
balance the game, is also in JSON files, one for each subject.

## Credits

Game by PinkCat83.

Contains music (c)2025 Retro Indie Josh (https://retroindiejosh.itch.io). Licensed under
[Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/).

---

To run the game, change it or add content, see [README_TECH.md](README_TECH.md).
