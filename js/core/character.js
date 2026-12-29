// The character: creation, resources, inventory and jewels.
// Pure rules: nothing here knows about the screen.

// Resources that never go over a maximum: `max_<resource>` in the settings or,
// without it, their starting value.
const CAPPED = ["health", "sanity", "food", "light"];

// Only used to tell the story: they change no rule. The name is free and,
// if it is empty, the texts use a default one in the current language.
export const GENDERS = ["man", "woman", "other"];
export const MAX_NAME_LENGTH = 24;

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
    this.settings = settings;
    this.catalog = catalog;
    this.name = name;
    this.gender = gender;
    this.stats = { ...stats };
    this.traits = traits.map((id) => catalog.traits.find((trait) => trait.id === id));
    this.items = [];
    this.jewels = [];
    this.gold = settings.gold;
    const start = { ...settings, light: baseLightRadius };
    this.baseHighest = Object.fromEntries(CAPPED.map(
      (resource) => [resource, settings[`max_${resource}`] ?? start[resource]],
    ));
    // Whatever starts at its maximum also does so when a trait raises it.
    const { highest } = this;
    for (const resource of CAPPED) {
      const isFull = start[resource] === this.baseHighest[resource];
      this[resource] = isFull ? highest[resource] : start[resource];
    }
    for (const id of settings.starting_items) this.addItem(id);
  }

  get isDead() {
    return this.health <= 0;
  }

  // Traits, worn jewels and carried items share the same kinds of effects.
  get effects() {
    return [...this.traits, ...this.jewels, ...this.items].map((source) => source.effects ?? {});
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
    return this.effects.reduce(
      (sum, effect) => sum + (effect.inventory_slots ?? 0), this.settings.inventory_slots,
    );
  }

  get lightRadius() {
    const light = this.effects.reduce(
      (sum, effect) => sum + (effect.light_radius ?? 0), this.light,
    );
    return Math.max(light, ...this.effects.map((effect) => effect.min_light_radius ?? 0));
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

  // An item as it is found. Its variation makes its bonus better or worse.
  makeItem(id, variation = 0) {
    const definition = this.define(id);
    const item = { ...definition, variation, usesLeft: definition.max_uses ?? Infinity };
    if (variation !== 0) item.bonus += variation;
    return item;
  }

  // Jewels, which are the items with a `slot`, are worn; the rest go to the
  // inventory. Returns false when there is no room.
  addItem(id, variation = 0) {
    return this.placeItem(this.makeItem(id, variation));
  }

  // The same with an item already made, which keeps the uses that it has left.
  placeItem(item) {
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
    // The item may have been raising a maximum.
    for (const resource of CAPPED) this.change(resource, 0);
  }

  // What could be left behind to make room for a new item.
  rivalsOf(id) {
    const { slot } = this.define(id);
    return slot ? this.jewels.filter((jewel) => jewel.slot === slot) : this.items;
  }

  itemsWithTag(tag) {
    return this.items.filter((item) => item.tags?.includes(tag));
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
