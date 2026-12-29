// Seeded random numbers: the same seed always produces the same floor.

export class Rng {
  constructor(seed) {
    // FNV-1a hash, turns any text into a 32-bit starting state.
    let hash = 2166136261;
    for (const char of String(seed)) {
      hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
    }
    this.state = hash >>> 0;
  }

  // Float in [0, 1). Mulberry32 algorithm.
  next() {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  // Integer in [min, max], both included.
  int(min, max) {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  chance(probability) {
    return this.next() < probability;
  }

  pick(list) {
    return list[this.int(0, list.length - 1)];
  }

  // Like pick, but items with a higher weight come out more often.
  pickWeighted(list, weightOf) {
    let left = this.next() * list.reduce((sum, item) => sum + weightOf(item), 0);
    return list.find((item) => (left -= weightOf(item)) < 0) ?? list.at(-1);
  }

  shuffle(list) {
    const result = [...list];
    for (let i = result.length - 1; i > 0; i--) {
      const j = this.int(0, i);
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }
}
