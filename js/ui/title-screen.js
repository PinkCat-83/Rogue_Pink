// Background of the title screen: the landscape title.png of content/images/ or, while
// there is none, a corridor of the dungeon with the character in it.

import { CHARACTER, drawCharacter } from "./character-views.js";
import { drawSprite, fetchSprite } from "./sprites.js";

const IMAGE_NAME = "title";
// Size of the corridor picture, the same as the landscapes of the game, and of its tiles.
const WIDTH = 160;
const HEIGHT = 90;
const TILE = 8;
// Row of tiles where the character stands, with a wall above and another one below.
const FLOOR_ROW = 9;
const CHARACTER_COLUMN = 10;
const EXIT_COLUMN = 14;
// Darkness by distance in tiles to the character; black beyond.
const DARKNESS = [0, 0, 0.2, 0.45, 0.65, 0.8, 0.9];
const COLORS = { background: "#000000", wall: "#ffffff", floor: "#14602c" };

export class TitleScreen {
  constructor(canvas) {
    this.canvas = canvas;
    addEventListener("resize", () => this.fit());
  }

  // Call after loading the images of the game, because the corridor uses them.
  async load() {
    // The image is optional, so its absence is not reported as a mistake.
    const image = await fetchSprite(IMAGE_NAME);
    this.canvas.width = image?.width ?? WIDTH;
    this.canvas.height = image?.height ?? HEIGHT;
    const context = this.canvas.getContext("2d");
    if (image) context.drawImage(image, 0, 0);
    else this.drawCorridor(context);
    this.fit();
  }

  drawCorridor(context) {
    context.fillStyle = COLORS.background;
    context.fillRect(0, 0, WIDTH, HEIGHT);
    context.fillStyle = COLORS.wall;
    context.fillRect(0, (FLOOR_ROW - 1) * TILE, WIDTH, TILE * 3);
    context.fillStyle = COLORS.floor;
    context.fillRect(0, FLOOR_ROW * TILE, WIDTH, TILE);
    // Half a tile to the left, so the character stands right in the center.
    context.translate(-TILE / 2, 0);
    drawSprite(context, "exit", EXIT_COLUMN * TILE, FLOOR_ROW * TILE, TILE);
    for (let column = 0; column <= WIDTH / TILE; column++) {
      const darkness = DARKNESS[Math.abs(column - CHARACTER_COLUMN)] ?? 1;
      context.fillStyle = `rgb(0 0 0 / ${darkness})`;
      context.fillRect(column * TILE, 0, TILE, HEIGHT);
    }
    drawCharacter(context, CHARACTER, "left", CHARACTER_COLUMN * TILE, FLOOR_ROW * TILE, TILE);
  }

  // Covers the screen, enlarged a whole number of times in pixels of the screen, so all
  // its pixels look the same size. What does not fit is cut off at the edges.
  fit() {
    const { canvas } = this;
    const ratio = window.devicePixelRatio || 1;
    const scale = Math.max(innerWidth / canvas.width, innerHeight / canvas.height) * ratio;
    const times = scale > 1 ? Math.ceil(scale - 0.01) : scale;
    canvas.style.width = `${(canvas.width * times) / ratio}px`;
    canvas.style.height = `${(canvas.height * times) / ratio}px`;
    canvas.style.imageRendering = times >= 1 ? "pixelated" : "auto";
  }
}
