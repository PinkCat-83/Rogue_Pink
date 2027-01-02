// Draws a floor on a canvas: either the whole floor, as it was after a given
// number of steps, or the surroundings of the character who explores it.

import { NO_ICON } from "../core/events.js";
import { Grid, keyOf } from "../core/grid.js";
import { drawBricks } from "./bricks.js";
import {
  CHARACTER, drawCharacter, FIRST_VIEW, PLAYER_CHARACTER, turnTo,
} from "./character-views.js";
import { drawShadows, shadowsOf } from "./shadows.js";
import { drawSprite, drawTile, OBSTACLE_SPRITE } from "./sprites.js";
import { imagesAt } from "./tiles.js";
import { drawWallOutline } from "./wall-outline.js";

// The ones of the walls and the floor are only seen while they have no images.
const COLORS = { background: "#000000", wall: "#ffffff", floor: "#14602c", highlight: "#ff4fa3" };
// Square under the mouse: whether the character can walk there.
const POINTER_COLORS = { open: "#4dff88", blocked: "#ff3b3b" };
// Tiles lit up because the character can walk there.
const WAY_COLOR = "77 255 136";
const WAY_FILL = 0.25;
const WAY_LINE = 0.8;
const MAX_TILE_SIZE = 40;
// Side of the images of the walls and the floor, in pixels.
const TILE_IMAGE_SIDE = 8;
// Tiles across the screen, besides the lit ones, when following the character.
const CLOSE_UP_MARGIN = 1;
// The camera does not get any closer than with this light radius.
const MIN_CLOSE_UP_RADIUS = 2;
const ZOOM_MS = 1400;
const WALK_MS = 130;
// How high the character hops in each step, in tiles.
const HOP_HEIGHT = 0.15;

const lerp = (from, to, amount) => from + (to - from) * amount;
const easeInOut = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - ((2 - 2 * t) ** 3) / 2);

export class MapView {
  constructor(canvas) {
    this.canvas = canvas;
    this.context = canvas.getContext("2d");
    this.floor = null;
    this.stepCount = 0;
    this.grid = new Grid();
    this.shadows = [];
    // Images of the walls, the floor and the obstacles: the tiles of the floor.
    this.tiles = {};
    this.showPath = false;
    // Whether the tiles where the character can walk are lit up while exploring.
    this.lightsWay = false;
    // While exploring: { exploration, from, zoomStart, walkStart }.
    this.walk = null;
    // Where the character looks: the name of a direction.
    this.facing = FIRST_VIEW;
    this.frame = null;
    // Position of the mouse on the page, or null when it is not over the map.
    this.pointer = null;
    this.shownCamera = null;
    this.observer = new ResizeObserver(() => this.draw());
    this.observer.observe(canvas);
  }

  setFloor(floor) {
    this.floor = floor;
    const tiles = [...floor.grid.tiles.values()];
    const xs = tiles.map((tile) => tile.x);
    const ys = tiles.map((tile) => tile.y);
    // The camera frames the finished floor, so it does not move while it grows.
    this.left = Math.min(...xs) - 1;
    this.top = Math.min(...ys) - 1;
    this.columns = Math.max(...xs) - this.left + 2;
    this.rows = Math.max(...ys) - this.top + 2;
  }

  show(stepCount) {
    this.stepCount = stepCount;
    this.grid = new Grid();
    for (const step of this.floor.steps.slice(0, stepCount)) {
      for (const { x, y, ...properties } of step.tiles) this.grid.set(x, y, properties);
    }
    this.shadows = shadowsOf([...this.grid.tiles.values()], (x, y) => this.grid.has(x, y));
    this.draw();
  }

  // --- Exploring ----------------------------------------------------------

  // Zooms in on the character, while the fog closes in around it.
  // Without `zoomsIn` it starts close up, so the floor is not given away.
  startExploring(exploration, animate, zoomsIn) {
    const now = performance.now();
    this.facing = FIRST_VIEW;
    this.walk = {
      exploration,
      animate,
      from: exploration.position,
      zoomStart: animate && zoomsIn ? now : -Infinity,
      walkStart: -Infinity,
    };
    this.draw();
  }

  stopExploring() {
    this.walk = null;
    this.draw();
  }

  // Call when the character tries to move, even if something blocks the way.
  turn(direction) {
    this.facing = turnTo(PLAYER_CHARACTER, this.facing, direction);
    this.draw();
  }

  // Call after the character has moved, with the position it came from.
  walkFrom(position) {
    this.walk.from = position;
    this.walk.walkStart = this.walk.animate ? performance.now() : -Infinity;
    this.draw();
  }

  // Call when the mouse moves over the map, or with null when it leaves.
  pointAt(pointer) {
    this.pointer = pointer;
    if (!this.walk) return;
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.draw());
  }

  // The tile { x, y } drawn at a position of the page, whether it exists or not.
  tileAt(pointer) {
    const { x, y, size, width, height, ratio } = this.shownCamera;
    const { left, top } = this.canvas.getBoundingClientRect();
    return {
      x: Math.floor(((pointer.x - left) * ratio - width / 2) / size + x),
      y: Math.floor(((pointer.y - top) * ratio - height / 2) / size + y),
    };
  }

  get isMoving() {
    return this.walk !== null && this.progress().step < 1;
  }

  progress() {
    const now = performance.now();
    const part = (start, duration) => Math.min(1, Math.max(0, (now - start) / duration));
    return {
      zoom: part(this.walk.zoomStart, ZOOM_MS),
      step: part(this.walk.walkStart, WALK_MS),
    };
  }

  // --- Drawing ------------------------------------------------------------

  // Center of the picture, in tiles, and size of a tile, in pixels.
  camera(width, height, ratio, character, zoom) {
    const size = Math.max(1, Math.floor(
      Math.min(width / this.columns, height / this.rows, MAX_TILE_SIZE * ratio),
    ));
    const overview = { x: this.left + this.columns / 2, y: this.top + this.rows / 2, size };
    if (!character) return overview;
    const radius = Math.max(MIN_CLOSE_UP_RADIUS, this.walk.exploration.lightRadius);
    const fitting = Math.min(width, height) / (radius * 2 + 1 + CLOSE_UP_MARGIN);
    // With images, a whole number of times their size, so all their pixels look the same.
    const closeUp = this.tiles.wall || this.tiles.floor
      ? Math.floor(fitting / TILE_IMAGE_SIDE) * TILE_IMAGE_SIDE || fitting : fitting;
    const eased = easeInOut(zoom);
    const current = size * (closeUp / size) ** eased;
    // The character travels to the center in step with the growing size.
    const travel = closeUp === size ? eased : (1 / size - 1 / current) / (1 / size - 1 / closeUp);
    return {
      x: lerp(overview.x, character.x + 0.5, travel),
      y: lerp(overview.y, character.y + 0.5, travel),
      size: current,
    };
  }

  draw() {
    cancelAnimationFrame(this.frame);
    const { canvas, context, floor, grid, walk } = this;
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(canvas.clientWidth * ratio);
    const height = Math.round(canvas.clientHeight * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    context.fillStyle = COLORS.background;
    context.fillRect(0, 0, width, height);
    if (!floor || width === 0 || height === 0) return;

    const { zoom, step } = walk ? this.progress() : { zoom: 0, step: 1 };
    const position = walk?.exploration.position;
    const character = walk && {
      x: lerp(walk.from.x, position.x, step),
      y: lerp(walk.from.y, position.y, step),
    };
    const camera = this.camera(width, height, ratio, character, zoom);
    const { size } = camera;
    this.shownCamera = { ...camera, width, height, ratio };
    // Edges are rounded to whole pixels, so no gaps appear between tiles.
    const toX = (x) => Math.round(width / 2 + (x - camera.x) * size);
    const toY = (y) => Math.round(height / 2 + (y - camera.y) * size);
    const fillTile = ({ x, y }, color) => {
      context.fillStyle = color;
      context.fillRect(toX(x), toY(y), toX(x + 1) - toX(x), toY(y + 1) - toY(y));
    };
    // Returns false if that place has no images.
    const drawImages = (kind, tile) => {
      const names = imagesAt(this.tiles, kind, tile, floor.seed);
      const left = toX(tile.x);
      const top = toY(tile.y);
      for (const name of names) {
        drawTile(context, name, left, top, toX(tile.x + 1) - left, toY(tile.y + 1) - top);
      }
      return names.length > 0;
    };
    const margin = size * 0.12;
    // Steps in size would be seen while the camera moves in.
    const limit = walk && zoom < 1 ? null : size;
    const drawFeature = (name, x, y) =>
      drawSprite(context, name, toX(x) + margin, toY(y) + margin, size - margin * 2, limit);
    const drawPlayer = (character, view, x, y) => drawCharacter(
      context, character, view, toX(x) + margin, toY(y) + margin, size - margin * 2, limit,
    );

    const tiles = [...grid.tiles.values()];
    const walls = grid.walls();
    for (const wall of walls) {
      // Under an image there is only the black background, in case it has transparent parts.
      if (!this.tiles.wall) fillTile(wall, COLORS.wall);
      drawImages("wall", wall);
    }
    drawWallOutline(context, walls, toX, toY);
    for (const tile of tiles) {
      if (!this.tiles.floor) {
        fillTile(tile, COLORS.floor);
        drawBricks(context, tile, toX, toY, size);
      }
      drawImages("floor", tile);
    }
    // Under the character and everything that is on the floor. The one of the character does not
    // go up when it hops.
    if (walk) {
      const { shadowDarkness, characterShadowDarkness } = walk.exploration;
      drawShadows(
        context, this.shadows, shadowDarkness * zoom,
        character, characterShadowDarkness * zoom, toX, toY, size,
      );
    }
    if (!walk) this.drawNewestPiece(fillTile, toX, toY, size);

    for (const { x, y, feature, onDirectPath } of tiles) {
      if (this.showPath && onDirectPath && !feature) {
        const dot = Math.max(2, Math.round(size / 4));
        const shift = Math.floor((size - dot) / 2);
        context.fillStyle = COLORS.highlight;
        context.fillRect(toX(x) + shift, toY(y) + shift, dot, dot);
      }
      if (feature === "obstacle" && drawImages("obstacle", { x, y })) continue;
      // While exploring, the character has left the starting tile.
      const isGone = walk && (feature === "start" || walk.exploration.isFinished(x, y));
      // Until the light reaches it, nobody knows which event waits on a tile.
      const icon = feature === "event" ? walk?.exploration.eventAt(x, y)?.icon : null;
      if (feature === "start") {
        if (!isGone) drawPlayer(CHARACTER, FIRST_VIEW, x, y);
      } else if (feature && !isGone && icon !== NO_ICON) {
        drawFeature(icon ?? (feature === "obstacle" ? OBSTACLE_SPRITE : feature), x, y);
      }
    }

    if (!walk) return;
    for (const tile of [...tiles, ...walls]) {
      const { exploration, from } = walk;
      const darkness = lerp(
        exploration.darknessAt(tile.x, tile.y, from),
        exploration.darknessAt(tile.x, tile.y),
        step,
      ) * zoom;
      if (darkness > 0) fillTile(tile, `rgb(0 0 0 / ${darkness})`);
    }
    if (this.lightsWay) this.drawWay(tiles, toX, toY, size, zoom, step);
    // Up and down again in each step, while the camera stays level.
    const hop = Math.sin(Math.PI * step) * HOP_HEIGHT;
    drawPlayer(PLAYER_CHARACTER, this.facing, character.x, character.y - hop);
    if (this.pointer) this.drawPointer(toX, toY, size);
    if (zoom < 1 || step < 1) this.frame = requestAnimationFrame(() => this.draw());
  }

  // Lights up the tiles in sight where the character can walk. They fade in and out as it moves.
  drawWay(tiles, toX, toY, size, zoom, step) {
    const { context } = this;
    const { exploration, from } = this.walk;
    const { position } = exploration;
    const reachable = exploration.reachable();
    // The tiles at the sides of the character can be walked to even without light.
    const isInSight = (x, y, place) => Number(exploration.darknessAt(x, y, place) < 1
      || Math.abs(x - place.x) + Math.abs(y - place.y) === 1);
    const line = Math.max(1, Math.round(size / 24));
    // Leaves a gap between tiles, so each one is seen as a place to tap.
    const inset = Math.max(1, Math.round(size / 16));
    context.lineWidth = line;
    for (const { x, y } of tiles) {
      if (!reachable.has(keyOf(x, y)) || (x === position.x && y === position.y)) continue;
      const strength = lerp(isInSight(x, y, from), isInSight(x, y, position), step) * zoom;
      if (strength === 0) continue;
      const left = toX(x) + inset;
      const top = toY(y) + inset;
      const width = toX(x + 1) - inset - left;
      const height = toY(y + 1) - inset - top;
      context.fillStyle = `rgb(${WAY_COLOR} / ${WAY_FILL * strength})`;
      context.fillRect(left, top, width, height);
      context.strokeStyle = `rgb(${WAY_COLOR} / ${WAY_LINE * strength})`;
      context.strokeRect(left + line / 2, top + line / 2, width - line, height - line);
    }
  }

  drawPointer(toX, toY, size) {
    const { x, y } = this.tileAt(this.pointer);
    const { exploration } = this.walk;
    if (x === exploration.position.x && y === exploration.position.y) return;
    const line = Math.max(2, Math.round(size / 16));
    this.context.strokeStyle = exploration.pathTo(x, y)
      ? POINTER_COLORS.open : POINTER_COLORS.blocked;
    this.context.lineWidth = line;
    this.context.strokeRect(toX(x) + line / 2, toY(y) + line / 2, size - line, size - line);
  }

  // Highlights the last piece added while the floor is still growing.
  drawNewestPiece(fillTile, toX, toY, size) {
    const { context, floor, stepCount } = this;
    const newest = floor.steps[stepCount - 1];
    if (!newest || stepCount >= floor.steps.length || newest.key === "step.exit") return;
    const hasSprite = newest.tiles.some((tile) => tile.feature);
    for (const tile of newest.tiles) {
      if (!hasSprite) {
        fillTile(tile, COLORS.highlight);
        continue;
      }
      const line = Math.max(1, Math.round(size / 12));
      context.strokeStyle = COLORS.highlight;
      context.lineWidth = line;
      context.strokeRect(
        toX(tile.x) + line / 2, toY(tile.y) + line / 2, size - line, size - line,
      );
    }
  }
}
