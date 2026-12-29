// Records everything that happens in an adventure, in order. It stores ids and
// numbers, not texts, so the story can be told in any language.
// Pure rules: nothing here knows about the screen.

export class Journal {
  // Food changes with every step, so it is only written down each time it
  // goes down past a multiple of `foodInterval`.
  constructor(foodInterval) {
    this.foodInterval = foodInterval;
    this.steps = 0;
    this.entries = [];
  }

  add(type, details = {}) {
    const entry = { type, step: this.steps, ...details };
    this.entries.push(entry);
    return entry;
  }

  // Call after each step, with the { food, health } from before and after it.
  addStep(before, after) {
    this.steps++;
    const tier = (food) => Math.ceil(food / this.foodInterval);
    if (tier(after.food) < tier(before.food)) this.add("food", { total: after.food });

    const amount = after.health - before.health;
    if (amount === 0) return;
    // Health lost by hunger in consecutive steps is a single entry that grows.
    const last = this.entries.at(-1);
    if (last?.type === "hunger") {
      last.amount += amount;
      last.total = after.health;
      last.lastStep = this.steps;
    } else {
      this.add("hunger", { amount, total: after.health, lastStep: this.steps });
    }
  }

  // The exit can be stepped on many times, but it is only discovered once.
  addExit() {
    const last = this.entries.findLast(({ type }) => type === "floor" || type === "exit");
    if (last?.type !== "exit") this.add("exit");
  }
}
