// Sparse grid: only the tiles that exist are stored, so a floor has no size limit.

export const DIRECTIONS = {
  right: { name: "right", x: 1, y: 0 },
  left: { name: "left", x: -1, y: 0 },
  up: { name: "up", x: 0, y: -1 },
  down: { name: "down", x: 0, y: 1 },
};

export const ALL_DIRECTIONS = Object.values(DIRECTIONS);

export const keyOf = (x, y) => `${x},${y}`;

export const opposite = (dir) =>
  ALL_DIRECTIONS.find((other) => other.x === -dir.x && other.y === -dir.y);

export const sidesOf = (dir) =>
  ALL_DIRECTIONS.filter((other) => other.x * dir.x + other.y * dir.y === 0);

export class Grid {
  constructor() {
    this.tiles = new Map();
  }

  get(x, y) {
    return this.tiles.get(keyOf(x, y));
  }

  has(x, y) {
    return this.tiles.has(keyOf(x, y));
  }

  // Creates the tile, or merges new properties into the existing one.
  set(x, y, properties) {
    const tile = this.get(x, y) ?? { x, y, room: null, corridor: null, feature: null };
    this.tiles.set(keyOf(x, y), Object.assign(tile, properties));
  }

  // Walls are not stored: a wall is any empty tile that touches a floor tile.
  walls() {
    const walls = new Map();
    for (const { x, y } of this.tiles.values()) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!this.has(x + dx, y + dy)) {
            walls.set(keyOf(x + dx, y + dy), { x: x + dx, y: y + dy });
          }
        }
      }
    }
    return [...walls.values()];
  }

  // Set of tile keys that can be walked to from a position.
  // `canEnter` receives a tile and tells whether it can be stepped on.
  reachableFrom(x, y, canEnter) {
    const seen = new Set([keyOf(x, y)]);
    const queue = [{ x, y }];
    for (const current of queue) {
      for (const dir of ALL_DIRECTIONS) {
        const tile = this.get(current.x + dir.x, current.y + dir.y);
        if (!tile || seen.has(keyOf(tile.x, tile.y)) || !canEnter(tile)) continue;
        seen.add(keyOf(tile.x, tile.y));
        queue.push(tile);
      }
    }
    return seen;
  }

  // Directions of the shortest way between two tiles, or null if there is none.
  // `canEnter` receives a tile and tells whether it can be stepped on.
  shortestPath(from, to, canEnter) {
    const cameBy = new Map([[keyOf(from.x, from.y), null]]);
    const queue = [from];
    for (const current of queue) {
      if (current.x === to.x && current.y === to.y) break;
      for (const dir of ALL_DIRECTIONS) {
        const tile = this.get(current.x + dir.x, current.y + dir.y);
        if (!tile || cameBy.has(keyOf(tile.x, tile.y)) || !canEnter(tile)) continue;
        cameBy.set(keyOf(tile.x, tile.y), dir);
        queue.push(tile);
      }
    }
    if (!cameBy.has(keyOf(to.x, to.y))) return null;
    const path = [];
    let { x, y } = to;
    for (let dir = cameBy.get(keyOf(x, y)); dir; dir = cameBy.get(keyOf(x, y))) {
      path.unshift(dir);
      x -= dir.x;
      y -= dir.y;
    }
    return path;
  }
}
