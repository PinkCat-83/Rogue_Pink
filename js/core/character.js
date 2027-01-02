// The character: creation, resources, inventory, light source, backpack and jewels.
// Pure rules: nothing here knows about the screen.

// Resources that never go over a maximum: `max_<resource>` in the settings or,
// without it, their starting value.
const CAPPED = ["health", "sanity", "food", "light"];

// The `slot` of the light sources and the one of the backpacks. Each one has room for a single item,
// apart from the inventory.
export const LIGHT_SLOT = "light";
export const BACKPACK_SLOT = "backpack";
// Where the character keeps the item of each of them, or null.
const SINGLE_PLACES = { [LIGHT_SLOT]: "lightSource", [BACKPACK_SLOT]: "backpack" };
const hasSinglePlace = ({ slot }) => Object.hasOwn(SINGLE_PLACES, slot);
// Jewels are worn, so events cannot use them. They can use the rest: the inventory, the light source
// and the backpack.
export const isJewel = (item) => Boolean(item.slot) && !hasSinglePlace(item);

// Only used to tell the story: they change no rule. The name is free and,
// if it is empty, the texts use a default one in the current language.
export const GENDERS = ["man", "woman", "other"];
export const MAX_NAME_LENGTH = 24;

// What tells an item apart from others with the same id: how it was found. It is what the journal and
// the saved games keep. `stat` is only there if the item raises one drawn at random, and with it there may
// be a second one: `otherStat` if the item raises it too, or `loweredStat` if it lowers it.
export const toNote = ({ id, variation, stat, otherStat, loweredStat }) => ({
  id, variation, ...(stat && { stat }), ...(otherStat && { otherStat }), ...(loweredStat && { loweredStat }),
});

// The second stat of a `random_roll_bonus`, by the name that tells whether it goes up or down.
const nameOther = (random, stat) => (random.other_amount > 0 ? { otherStat: stat } : { loweredStat: stat });

// Draws the stats of a `random_roll_bonus`, which are never the same one, as they are kept in an item.
export function drawBonusStats(random, rng) {
  const stat = rng.pick(random.stats);
  if (random.other_amount === undefined) return { stat };
  return { stat, ...nameOther(random, rng.pick(random.stats.filter((other) => other !== stat))) };
}

// Tells whether a choice of stats, traits and gender follows the creation rules.
export function isValidCreation(settings, { stats, traits, gender }) {
  const values = settings.stats.map((stat) => stats[stat]);
  return values.every((value) => Number.isInteger(value) && value >= 0 && value <= settings.max_per_stat)
    && values.reduce((sum, value) => sum + value, 0) === settings.stat_points
    && new Set(traits).size === traits.length
    && traits.length === settings.traits_to_choose
    && GENDERS.includes(gender);
}

// Shares out all the points and picks the traits and the gender at random.
export function randomCreation(settings, traitList, rng) {
  const stats = Object.fromEntries(settings.stats.map((stat) => [stat, 0]));
  for (let i = 0; i < settings.stat_points; i++) {
    stats[rng.pick(settings.stats.filter((stat) => stats[stat] < settings.max_per_stat))]++;
  }
  const traits = rng.shuffle(traitList.map(({ id }) => id)).slice(0, settings.traits_to_choose);
  return { stats, traits, gender: rng.pick(GENDERS) };
}

export class Character {
  // `catalog` holds the contents of the data files: { traits, items, loot }.
  constructor(settings, catalog, { name = "", gender, stats, traits }, baseLightRadius) {
    if (!isValidCreation(settings, { stats, traits, gender })) throw new Error("Invalid character");
    this.setUp(settings, catalog, { name, gender, stats, traits }, baseLightRadius);
    const start = { ...settings, light: baseLightRadius };
    // Whatever starts at its maximum also does so when a trait raises it.
    const { highest } = this;
    for (const resource of CAPPED) {
      const isFull = start[resource] === this.baseHighest[resource];
      this[resource] = isFull ? highest[resource] : start[resource];
    }
    // What has a slot goes first, because a backpack makes room for the rest.
    const starting = settings.starting_items.map((id) => this.makeItem(id));
    for (const item of starting.filter(({ slot }) => slot)) this.placeItem(item);
    for (const item of starting.filter(({ slot }) => !slot)) this.placeItem(item);
  }

  // Everything but the resources and what is carried.
  setUp(settings, catalog, { name, gender, stats, traits }, baseLightRadius) {
    this.settings = settings;
    this.catalog = catalog;
    this.name = name;
    this.gender = gender;
    this.stats = { ...stats };
    this.traits = traits.map((id) => catalog.traits.find((trait) => trait.id === id)).filter(Boolean);
    this.items = [];
    for (const place of Object.values(SINGLE_PLACES)) this[place] = null;
    this.jewels = [];
    // Whether the player sees the real chance of each option, and not only how risky it is.
    this.seesChances = false;
    this.gold = settings.gold;
    const start = { ...settings, light: baseLightRadius };
    this.baseHighest = Object.fromEntries(CAPPED.map(
      (resource) => [resource, settings[`max_${resource}`] ?? start[resource]],
    ));
  }

  // Plain data to save the character, with items and traits as ids.
  pack() {
    const { name, gender, stats, gold } = this;
    // An item without a limit of uses is kept without it: JSON has no infinity.
    const packItem = (item) => ({
      ...toNote(item), ...(Number.isFinite(item.usesLeft) && { usesLeft: item.usesLeft }),
    });
    return {
      name,
      gender,
      stats,
      gold,
      traits: this.traits.map(({ id }) => id),
      items: this.items.map(packItem),
      ...Object.fromEntries(Object.values(SINGLE_PLACES).map(
        (place) => [place, this[place] && packItem(this[place])],
      )),
      jewels: this.jewels.map(packItem),
      seesChances: this.seesChances,
      ...Object.fromEntries(CAPPED.map((resource) => [resource, this[resource]])),
    };
  }

  // The opposite of pack. Stats, traits and items follow the data files as they are now, so it does
  // not have to be a character that could be created today.
  static unpack(settings, catalog, saved, baseLightRadius) {
    const character = Object.create(Character.prototype);
    const noStats = Object.fromEntries(settings.stats.map((stat) => [stat, 0]));
    character.setUp(
      settings, catalog, { ...saved, stats: { ...noStats, ...saved.stats } }, baseLightRadius,
    );
    character.gold = saved.gold;
    // The games saved before it existed do not have it.
    character.seesChances = saved.seesChances === true;
    const unpackItems = (items) => items
      .filter(({ id }) => catalog.items.some((item) => item.id === id))
      .map(({ usesLeft, ...note }) => {
        const item = character.makeFound(note);
        return { ...item, usesLeft: Math.min(usesLeft ?? Infinity, item.usesLeft) };
      });
    // Games saved before the light slot existed have their torches in the inventory. Only the one with
    // the most uses left is kept. The inventory may end up with more items than fit: see `extraItems`.
    const places = Object.entries(SINGLE_PLACES);
    const carried = unpackItems([...places.map(([, place]) => saved[place]), ...saved.items].filter(Boolean));
    character.items = carried.filter((item) => !hasSinglePlace(item));
    for (const [slot, place] of places) {
      [character[place] = null] = carried.filter((item) => item.slot === slot)
        .sort((a, b) => Number(a.usesLeft < b.usesLeft) - Number(a.usesLeft > b.usesLeft));
    }
    character.jewels = unpackItems(saved.jewels);
    // After the items, which can raise a maximum.
    const { highest } = character;
    for (const resource of CAPPED) character[resource] = Math.min(saved[resource], highest[resource]);
    return character;
  }

  get isDead() {
    return this.health <= 0;
  }

  // The inventory, the light source and the backpack.
  get usableByEvents() {
    return [...this.items, ...Object.values(SINGLE_PLACES).map((place) => this[place])].filter(Boolean);
  }

  // Everything that the character has with it.
  get belongings() {
    return [...this.usableByEvents, ...this.jewels];
  }

  // Traits and belongings share the same kinds of effects.
  get effects() {
    return [...this.traits, ...this.belongings].map((source) => source.effects ?? {});
  }

  // The maximum of each capped resource.
  get highest() {
    return Object.fromEntries(CAPPED.map((resource) => [resource, this.effects.reduce(
      (sum, effect) => sum + (effect.max_bonus?.[resource] ?? 0), this.baseHighest[resource],
    )]));
  }

  // How much less food the events take.
  get eventFoodSaving() {
    return this.effects.reduce((sum, effect) => sum + (effect.event_food_saving ?? 0), 0);
  }

  get inventorySlots() {
    return Math.max(0, this.effects.reduce(
      (sum, effect) => sum + (effect.inventory_slots ?? 0), this.settings.inventory_slots,
    ));
  }

  // How many items of the inventory do not fit in it. It happens when something that made room, such as
  // a backpack, is gone. They are still carried until the player chooses what to leave.
  get extraItems() {
    return Math.max(0, this.items.length - this.inventorySlots);
  }

  // The same, if `newItem` took the place of `item`, which is worn or has a place of its own.
  extraItemsAfterSwap(item, newItem) {
    const slotsOf = ({ effects }) => effects?.inventory_slots ?? 0;
    return Math.max(0, this.items.length - (this.inventorySlots - slotsOf(item) + slotsOf(newItem)));
  }

  // How many tiles the character would see around it if there were no limit.
  get unlimitedLightRadius() {
    const light = this.effects.reduce(
      (sum, effect) => sum + (effect.light_radius ?? 0), this.light,
    );
    // Some items take light away, but never more than there is.
    return Math.max(0, light, ...this.effects.map((effect) => effect.min_light_radius ?? 0));
  }

  // The most that the character can see, whatever it carries.
  get maxLightRadius() {
    return this.settings.max_light_radius ?? Infinity;
  }

  get lightRadius() {
    return Math.min(this.unlimitedLightRadius, this.maxLightRadius);
  }

  // The traits and the belongings that change a total, as [{ source, amount }]. `amountOf` receives the
  // effects of each one and returns what it adds or takes, if anything.
  contributions(amountOf) {
    return [...this.traits, ...this.belongings]
      .map((source) => ({ source, amount: amountOf(source.effects ?? {}) ?? 0 }))
      .filter(({ amount }) => amount !== 0);
  }

  // What is added to the die when rolling with a stat.
  rollBonus(stat) {
    return this.effects.reduce(
      (sum, effect) => sum + (effect.roll_bonus?.[stat] ?? 0), this.stats[stat],
    );
  }

  define(id) {
    const definition = this.catalog.items.find((item) => item.id === id);
    if (!definition) throw new Error(`Unknown item: ${id}`);
    return definition;
  }

  // An item as it is found. Its variation makes its bonus better or worse, and `stat` is the one that
  // it raises if it has `random_roll_bonus`. Without it, as in the games saved before the stats were
  // drawn, it is the first of its list. With `other_amount`, `otherStat` is the second one that changes, up
  // or down; without it, it is the first of the list that is not `stat`.
  makeItem(id, variation = 0, stat = undefined, otherStat = undefined) {
    const definition = this.define(id);
    const item = { ...definition, variation, usesLeft: definition.max_uses ?? Infinity };
    if (variation !== 0) item.bonus += variation;
    const { random_roll_bonus: random, ...effects } = definition.effects ?? {};
    if (random) {
      const isStat = (name) => this.settings.stats.includes(name);
      item.stat = isStat(stat) ? stat : random.stats[0];
      const bonuses = { ...effects.roll_bonus };
      const add = (name, amount) => { bonuses[name] = (bonuses[name] ?? 0) + amount; };
      add(item.stat, random.amount);
      if (random.other_amount !== undefined) {
        const other = isStat(otherStat) && otherStat !== item.stat
          ? otherStat : random.stats.find((name) => name !== item.stat);
        Object.assign(item, nameOther(random, other));
        add(other, random.other_amount);
      }
      item.effects = { ...effects, roll_bonus: bonuses };
    }
    return item;
  }

  // The same from what was written down about it: see toNote.
  makeFound({ id, variation, stat, otherStat, loweredStat }) {
    return this.makeItem(id, variation, stat, otherStat ?? loweredStat);
  }

  // The items with a `slot` go to it, which is the one of the light, the one of the backpack or one of
  // the jewels; the rest go to the inventory. Returns false when there is no room.
  addItem(id, variation = 0, stat = undefined, otherStat = undefined) {
    return this.placeItem(this.makeItem(id, variation, stat, otherStat));
  }

  // The same with an item already made, which keeps the uses that it has left.
  placeItem(item) {
    if (hasSinglePlace(item)) {
      const place = SINGLE_PLACES[item.slot];
      if (this[place]) return false;
      this[place] = item;
      return true;
    }
    if (item.slot) {
      const worn = this.jewels.filter((jewel) => jewel.slot === item.slot).length;
      if (worn >= (this.settings.jewel_slots[item.slot] ?? 0)) return false;
      this.jewels.push(item);
      return true;
    }
    if (this.items.length >= this.inventorySlots) return false;
    this.items.push(item);
    return true;
  }

  removeItem(item) {
    this.items = this.items.filter((other) => other !== item);
    this.jewels = this.jewels.filter((other) => other !== item);
    for (const place of Object.values(SINGLE_PLACES)) if (this[place] === item) this[place] = null;
    // The item may have been raising a maximum.
    for (const resource of CAPPED) this.change(resource, 0);
  }

  // Puts a new light source in the place of the one that is carried, which is gone. Returns that one, or
  // null if there was none.
  replaceLight(id) {
    const lost = this.lightSource;
    if (lost) this.removeItem(lost);
    this.addItem(id);
    return lost;
  }

  // Changes an item for another one already made. In the inventory, the new one takes its place. Returns
  // false if the new one has no room: the old one is gone anyway.
  replaceItem(item, newItem) {
    const index = this.items.indexOf(item);
    this.removeItem(item);
    if (index < 0 || newItem.slot) return this.placeItem(newItem);
    this.items.splice(index, 0, newItem);
    return true;
  }

  // What could be left behind to make room for a new item.
  rivalsOf(id) {
    const definition = this.define(id);
    const { slot } = definition;
    if (hasSinglePlace(definition)) return [this[SINGLE_PLACES[slot]]].filter(Boolean);
    return slot ? this.jewels.filter((jewel) => jewel.slot === slot) : this.items;
  }

  // The ones that an event can use. Jewels cannot be used.
  itemsWithTag(tag) {
    return this.usableByEvents.filter((item) => item.tags?.includes(tag));
  }

  // How much there is of a resource or a stat.
  valueOf(name) {
    return this.stats[name] ?? this[name];
  }

  // Adds an amount to a resource or a stat. Returns how much it really changed. Stats can
  // go over the limit that they have when creating the character.
  change(name, amount) {
    const before = this.valueOf(name);
    const owner = name in this.stats ? this.stats : this;
    owner[name] = Math.max(0, Math.min(this.highest[name] ?? Infinity, before + amount));
    return owner[name] - before;
  }

  // Every step uses up food; without food, it takes health.
  takeStep() {
    if (this.food > 0) this.change("food", -this.settings.food_per_step);
    else this.change("health", -this.settings.starvation_damage_per_step);
  }
}
