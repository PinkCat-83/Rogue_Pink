// Floor generator. Pure rules: nothing here knows about the screen.
//
// Order of work:
//   1. main       start, corridor, room, corridor, room... until the exit room
//   2. branches   optional corridors and rooms that grow from existing rooms
//   3. extras     each dead end may get an additional small reward room
//   4. obstacles  never on the direct path, so the exit is always reachable
//   5. events     in rooms and corridors
//
// Everything that happens is also recorded as a list of steps, so a viewer can
// replay the generation. A step is:
//   { phase, key, params, tiles: [{ x, y, ...properties }] }

import { Rng } from "./rng.js";
import { ALL_DIRECTIONS, DIRECTIONS, Grid, keyOf, opposite, sidesOf } from "./grid.js";

export const PHASES = ["main", "branches", "extras", "obstacles", "events"];

const MAX_FLOOR_ATTEMPTS = 200;
const MAX_SEGMENT_ATTEMPTS = 40;
// Safety limit for corridors that cross long rooms.
const MAX_CROSSED_TILES = 40;

// Eight-sided die: 1-2 right, 3-4 left, 5-6 up, 7-8 down.
const DIE_FACES = [
  DIRECTIONS.right, DIRECTIONS.right,
  DIRECTIONS.left, DIRECTIONS.left,
  DIRECTIONS.up, DIRECTIONS.up,
  DIRECTIONS.down, DIRECTIONS.down,
];

// Generates a floor, or returns null when the configuration leaves no way to do it.
export function generateFloor(config, seed) {
  const rng = new Rng(seed);
  let rejected = 0;
  for (let attempt = 1; attempt <= MAX_FLOOR_ATTEMPTS; attempt++) {
    const builder = new FloorBuilder(config, rng);
    const success = builder.build();
    rejected += builder.rejected;
    if (success) return { ...builder.result(), seed, attempts: attempt, rejected };
  }
  return null;
}

class FloorBuilder {
  constructor(config, rng) {
    this.config = config;
    this.rng = rng;
    this.grid = new Grid();
    this.rooms = [];
    this.corridors = [];
    this.steps = [];
    this.directPath = new Set();
    this.start = { x: 0, y: 0 };
    this.exit = null;
    this.exitRoom = null;
    this.rejected = 0;
    this.phase = "main";
  }

  build() {
    const { config, rng } = this;
    const roomTarget = rng.int(config.min_rooms, config.max_rooms);
    const mainTarget = Math.min(
      roomTarget,
      rng.int(config.min_main_path_rooms, config.max_main_path_rooms),
    );

    if (!this.buildMainPath(mainTarget)) return false;
    this.phase = "branches";
    if (!this.buildBranches(roomTarget)) return false;
    this.phase = "extras";
    this.buildExtraRooms();
    this.phase = "obstacles";
    this.placeObstacles();
    this.phase = "events";
    this.placeEvents();
    return true;
  }

  result() {
    const { grid, rooms, corridors, steps, directPath, start, exit, exitRoom } = this;
    return { grid, rooms, corridors, steps, directPath, start, exit, exitRoom };
  }

  // Applies a change to the grid and records it for the replay.
  record(key, params, tiles) {
    for (const { x, y, ...properties } of tiles) this.grid.set(x, y, properties);
    this.steps.push({ phase: this.phase, key, params, tiles });
  }

  // --- Phase 1: main path -------------------------------------------------

  buildMainPath(roomCount) {
    let room = null;
    for (let i = 1; i <= roomCount; i++) {
      const next = this.addSegment(room, { withRoom: true, isExitRoom: i === roomCount });
      if (!next) return false;
      room = next.room;
    }
    this.exitRoom = room;
    this.placeExit();
    return true;
  }

  placeExit() {
    const { door } = this.exitRoom;
    const options = roomTiles(this.exitRoom).filter((t) => t.x !== door.x || t.y !== door.y);
    this.exit = this.rng.pick(options);
    this.traceDirectPath();
    this.record("step.exit", {}, [
      { ...this.exit, feature: "exit" },
      ...[...this.directPath].map((key) => {
        const [x, y] = key.split(",").map(Number);
        return { x, y, onDirectPath: true };
      }),
    ]);
  }

  // Stores one guaranteed route from the start to the exit.
  traceDirectPath() {
    const add = (tile) => this.directPath.add(keyOf(tile.x, tile.y));
    this.rooms.forEach((room, index) => {
      this.corridors[index].tiles.forEach(add);
      const leaving = this.corridors[index + 1];
      const target = leaving ? leaving.origin : this.exit;
      walkInLShape(room.door, target, this.rng.chance(0.5)).forEach(add);
    });
  }

  // --- Phase 2: branches --------------------------------------------------

  buildBranches(roomTarget) {
    const { config, rng } = this;
    const rollExits = (room) => {
      const total = rng.int(config.min_corridors_per_room, config.max_corridors_per_room);
      return Array(Math.max(0, total - room.usedWalls.size)).fill(room);
    };
    // Each entry is a room that still has to grow one more corridor.
    let pending = this.rooms.flatMap(rollExits);

    // First the branches that lead to a room, until the room count is met.
    let failures = 0;
    while (this.rooms.length < roomTarget) {
      let origin;
      if (pending.length > 0) {
        origin = pending.splice(rng.int(0, pending.length - 1), 1)[0];
      } else {
        const open = this.rooms.filter((r) => r.usedWalls.size < config.max_corridors_per_room);
        if (open.length === 0) break;
        origin = rng.pick(open);
      }
      const segment = this.addSegment(origin, { withRoom: true });
      if (segment) pending.push(...rollExits(segment.room));
      else if (++failures > 20) break;
    }
    if (this.rooms.length < config.min_rooms) return false;

    // The rest are corridors that lead nowhere, or join something by chance.
    for (const origin of rng.shuffle(pending)) this.addSegment(origin, { withRoom: false });
    return true;
  }

  // --- Phase 3: extra rooms -----------------------------------------------

  // These do not count towards max_rooms.
  buildExtraRooms() {
    for (const corridor of this.corridors) {
      if (corridor.room || !this.isDeadEnd(corridor)) continue;
      if (!this.rng.chance(this.config.extra_room_chance)) continue;
      for (let i = 0; i < MAX_SEGMENT_ATTEMPTS; i++) {
        const room = this.rollRoom(corridor);
        if (this.roomFits(room, corridor) && this.keepsExitGuarded([], room)) {
          room.isExtra = true;
          this.commitRoom(room, corridor);
          break;
        }
        this.rejected++;
      }
    }
  }

  isDeadEnd(corridor) {
    const { x, y } = corridor.tiles.at(-1);
    return ALL_DIRECTIONS.filter((dir) => this.grid.has(x + dir.x, y + dir.y)).length === 1;
  }

  // --- Phase 4: obstacles -------------------------------------------------

  placeObstacles() {
    const { config, rng } = this;
    if (!config.allow_obstacles) return;
    for (const room of this.rooms) {
      if (Math.min(room.width, room.height) < config.min_room_size_with_obstacles) continue;
      const count = rng.int(config.min_obstacles, config.max_obstacles);
      const free = this.freeTiles(roomTiles(room)).filter(
        (tile) => !this.directPath.has(keyOf(tile.x, tile.y)),
      );
      for (const tile of rng.shuffle(free).slice(0, count)) {
        this.record("step.obstacle", {}, [{ x: tile.x, y: tile.y, feature: "obstacle" }]);
      }
    }
  }

  // --- Phase 5: events ----------------------------------------------------

  placeEvents() {
    const { config, rng } = this;
    for (const room of this.rooms) {
      // Small rooms hold fewer events, so they are never packed.
      const capacity = Math.max(
        config.min_events_per_room,
        Math.floor((room.width * room.height) / config.room_tiles_per_event),
      );
      const most = Math.min(config.max_events_per_room, capacity);
      const count = room.isExtra ? 1 : rng.int(config.min_events_per_room, most);
      this.placeEventsOn(roomTiles(room), count, "step.event_room");
    }
    for (const corridor of this.corridors) {
      const count = rng.int(config.min_events_per_corridor, config.max_events_per_corridor);
      // Where a corridor crosses a room, that tile belongs to the room.
      const own = corridor.tiles.filter((tile) => this.grid.get(tile.x, tile.y).room === null);
      this.placeEventsOn(own, count, "step.event_corridor");
    }
  }

  placeEventsOn(tiles, count, key) {
    for (const tile of this.rng.shuffle(this.freeTiles(tiles)).slice(0, count)) {
      this.record(key, {}, [{ x: tile.x, y: tile.y, feature: "event" }]);
    }
  }

  freeTiles(tiles) {
    return tiles.filter((tile) => this.grid.get(tile.x, tile.y).feature === null);
  }

  // --- Segments: one corridor, with or without a room at its end ----------

  // Rolls a segment again and again until it fits. Returns null if it never does.
  addSegment(originRoom, { withRoom, isExitRoom = false }) {
    for (let i = 0; i < MAX_SEGMENT_ATTEMPTS; i++) {
      const corridor = this.rollCorridor(originRoom);
      if (corridor) {
        const room = withRoom ? this.rollRoom(corridor) : null;
        const fits = !room || this.roomFits(room, corridor);
        if (fits && this.keepsExitGuarded(corridor.tiles, room, isExitRoom)) {
          this.commitCorridor(corridor, originRoom);
          if (room) this.commitRoom(room, corridor);
          return { corridor, room };
        }
      }
      this.rejected++;
    }
    return null;
  }

  // Returns a corridor that has not been added to the grid yet, or null.
  rollCorridor(originRoom) {
    const { config, rng } = this;
    const tiles = [];
    const own = new Set();
    let origin = null;
    let position;
    let direction;
    let die = null;
    let carved = 0;

    const add = (next, dir, dieFace) => {
      const crossing = this.grid.has(next.x, next.y);
      tiles.push({ ...next, direction: dir, die: dieFace, crossing });
      own.add(keyOf(next.x, next.y));
      position = next;
      direction = dir;
      if (!crossing) carved++;
      return crossing;
    };

    if (originRoom) {
      // Leave through a wall that has no corridor yet, at a random height.
      const walls = ALL_DIRECTIONS.filter((dir) => !originRoom.usedWalls.has(dir.name));
      if (walls.length === 0) return null;
      direction = rng.pick(walls);
      origin = rng.pick(wallTiles(originRoom, direction));
      position = origin;
      if (!this.canCarve(position, direction, own, originRoom)) return null;
      add(moved(position, direction), direction, null);
    } else {
      die = rng.int(1, 8);
      add({ ...this.start }, DIE_FACES[die - 1], die);
    }

    let crossing = false;
    while (tiles.length < config.max_corridor_length + MAX_CROSSED_TILES) {
      // A corridor never ends in the middle of something it is crossing.
      if (!crossing && carved >= config.min_corridor_length) {
        if (carved >= config.max_corridor_length) break;
        if (!rng.chance(config.corridor_continue_chance)) break;
      }
      const move = this.rollMove(position, direction, own, originRoom, crossing);
      if (!move) return null;
      crossing = add(moved(position, move.direction), move.direction, move.die);
    }
    if (crossing) return null;
    // Ending right against the room it came from would be a loop to nowhere.
    const ahead = this.grid.get(position.x + direction.x, position.y + direction.y);
    if (originRoom && ahead?.room === originRoom.id) return null;
    return { id: this.corridors.length, tiles, origin, direction, room: null };
  }

  // Decides the next move: usually straight on, otherwise the die chooses a side.
  rollMove(position, direction, own, originRoom, crossing) {
    const { config, rng } = this;
    const allowed = (dir) => this.canCarve(position, dir, own, originRoom);
    const canGoStraight = allowed(direction);
    // Whatever is being crossed is crossed in a straight line.
    if (crossing) return canGoStraight ? { direction, die: null } : null;

    const turns = sidesOf(direction).filter(allowed);
    if (canGoStraight && (turns.length === 0 || rng.chance(config.straight_chance))) {
      return { direction, die: null };
    }
    if (turns.length === 0) return null;
    // Roll again while the die shows a direction that is not a valid turn.
    let die;
    do die = rng.int(1, 8); while (!turns.includes(DIE_FACES[die - 1]));
    return { direction: DIE_FACES[die - 1], die };
  }

  // Checks that moving one tile keeps the corridor one tile wide.
  canCarve(from, direction, own, originRoom) {
    const next = moved(from, direction);
    if (own.has(keyOf(next.x, next.y))) return false;
    const existing = this.grid.get(next.x, next.y);
    if (existing) {
      // Crossing other rooms and corridors is welcome: it creates loops.
      return !originRoom || existing.room !== originRoom.id;
    }
    const isTaken = (x, y) => own.has(keyOf(x, y)) || this.grid.has(x, y);
    if (sidesOf(direction).some((side) => isTaken(next.x + side.x, next.y + side.y))) return false;
    return !own.has(keyOf(next.x + direction.x, next.y + direction.y));
  }

  // Rolls a room attached to the end of a corridor.
  rollRoom(corridor) {
    const { config, rng } = this;
    const width = rng.int(config.min_room_size, config.max_room_size);
    const height = rng.int(config.min_room_size, config.max_room_size);
    const { direction } = corridor;
    const door = moved(corridor.tiles.at(-1), direction);
    let { x, y } = door;
    if (direction.x === 0) x -= rng.int(0, width - 1);
    else y -= rng.int(0, height - 1);
    if (direction.x < 0) x -= width - 1;
    if (direction.y < 0) y -= height - 1;
    return {
      id: this.rooms.length, x, y, width, height, door,
      usedWalls: new Set([opposite(direction).name]),
      isExtra: false,
    };
  }

  // Rooms never touch each other. They may sit on top of an older corridor, as
  // long as it goes through the room and does not run along one of its walls.
  roomFits(room, corridor) {
    const own = new Set(corridor.tiles.slice(0, -1).map((tile) => keyOf(tile.x, tile.y)));
    for (let y = room.y - 1; y <= room.y + room.height; y++) {
      for (let x = room.x - 1; x <= room.x + room.width; x++) {
        if (own.has(keyOf(x, y)) && !isCorner(room, x, y)) return false;
        const tile = this.grid.get(x, y);
        if (tile && (tile.room !== null || (tile.x === 0 && tile.y === 0))) return false;
      }
    }
    const last = corridor.tiles.at(-1);
    const isTaken = (tile) =>
      this.grid.has(tile.x, tile.y) || (tile.x === last.x && tile.y === last.y);
    return ALL_DIRECTIONS.every((dir) => {
      const outside = wallTiles(room, dir).map((tile) => moved(tile, dir));
      return !outside.some((tile, i) => i > 0 && isTaken(tile) && isTaken(outside[i - 1]));
    });
  }

  // The exit can never be reached without going through some other room first.
  keepsExitGuarded(newTiles, newRoom, newRoomIsExit = false) {
    const exitRoom = newRoomIsExit ? newRoom : this.exitRoom;
    if (!exitRoom) return true;
    const trial = new Grid();
    for (const tile of this.grid.tiles.values()) trial.set(tile.x, tile.y, { room: tile.room });
    for (const tile of newTiles) trial.set(tile.x, tile.y, {});
    if (newRoom) for (const tile of roomTiles(newRoom)) trial.set(tile.x, tile.y, { room: newRoom.id });
    const reached = trial.reachableFrom(
      this.start.x, this.start.y,
      (tile) => tile.room === null || tile.room === exitRoom.id,
    );
    return !roomTiles(exitRoom).some((tile) => reached.has(keyOf(tile.x, tile.y)));
  }

  commitCorridor(corridor, originRoom) {
    this.corridors.push(corridor);
    if (originRoom) originRoom.usedWalls.add(corridor.tiles[0].direction.name);
    corridor.tiles.forEach((tile, index) => {
      const { x, y, die, crossing, direction } = tile;
      const properties = { x, y };
      if (!crossing) properties.corridor = corridor.id;
      const params = { dir: direction.name, n: index + 1, die };
      let key = "step.corridor_straight";
      if (index === 0) {
        key = originRoom ? "step.corridor_leave" : "step.start";
        if (!originRoom) properties.feature = "start";
      } else if (crossing) key = "step.corridor_cross";
      else if (die !== null) key = "step.corridor_turn";
      this.record(key, params, [properties]);
    });
  }

  commitRoom(room, corridor) {
    this.rooms.push(room);
    corridor.room = room;
    const key = room.isExtra ? "step.extra_room" : "step.room";
    const params = { n: this.rooms.length, w: room.width, h: room.height };
    this.record(key, params, roomTiles(room).map((tile) => ({ ...tile, room: room.id })));
  }
}

// --- Geometry helpers -----------------------------------------------------

function moved(position, direction) {
  return { x: position.x + direction.x, y: position.y + direction.y };
}

function roomTiles(room) {
  const tiles = [];
  for (let y = room.y; y < room.y + room.height; y++) {
    for (let x = room.x; x < room.x + room.width; x++) tiles.push({ x, y });
  }
  return tiles;
}

// Tiles of the room that touch one of its walls.
function wallTiles(room, direction) {
  return roomTiles(room).filter(({ x, y }) => {
    const nextX = x + direction.x;
    const nextY = y + direction.y;
    return nextX < room.x || nextX >= room.x + room.width
      || nextY < room.y || nextY >= room.y + room.height;
  });
}

function isCorner(room, x, y) {
  const outsideX = x < room.x || x >= room.x + room.width;
  const outsideY = y < room.y || y >= room.y + room.height;
  return outsideX && outsideY;
}

function walkInLShape(from, to, horizontalFirst) {
  const tiles = [{ x: from.x, y: from.y }];
  let { x, y } = from;
  const walkX = () => { while (x !== to.x) { x += Math.sign(to.x - x); tiles.push({ x, y }); } };
  const walkY = () => { while (y !== to.y) { y += Math.sign(to.y - y); tiles.push({ x, y }); } };
  if (horizontalFirst) { walkX(); walkY(); } else { walkY(); walkX(); }
  return tiles;
}
