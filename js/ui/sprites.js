// Images of the game: PNG files, always in one of the five folders of content/images/.
// Events and items name theirs in `sprite`, without folder or extension: "chest" is chest.png.
// Events can also name the one that shows them on the map, in `icon`.

// The ones the game uses by itself, besides those of events and items.
export const OBSTACLE_SPRITE = "obstacle-1"; // For the floors that do not choose theirs.
export const GAME_SPRITES = ["exit", "event", OBSTACLE_SPRITE, "tombstone"];

// The picture of the events that have none: content/images/landscapes/default_event.png. It is
// optional: without that file, those events are shown without a picture.
export const DEFAULT_EVENT_SPRITE = "default_event";
// The question mark of the map, which the editor gives to new events. It is not a picture.
const NO_PICTURE = "event";

const IMAGES_DIR = "content/images/";
// Where an image is looked for when it is not where index.json says, because it was moved
// after writing it: 8x8 icons of the items, 8x8 icons only for the map, 160x90
// landscapes of the events, 8x8 tiles of the walls, the floor and the obstacles, and the views of
// the characters on the map.
const FOLDERS = ["icons/", "map_icons/", "landscapes/", "tiles/", "playable_characters/"];

const MISSING_COLORS = ["#ff4fa3", "#000000"];

// { name: ImageBitmap }. The ones that could not be loaded are left out.
const images = new Map();

// { name: path in content/images/ }, from index.json.
let paths = new Map();

export const spriteFile = (name) => `${name}.png`;

const imageOf = (name) => images.get(name);

export const hasSprite = (name) => images.has(name);

// `index` is the list of paths in index.json. If two images share a name, the first is used.
export function pathsByName(index) {
  const found = new Map();
  for (const path of index) {
    const name = path.slice(path.lastIndexOf("/") + 1).replace(/\.png$/i, "");
    if (found.has(name)) console.warn(`Two images are called ${name}: ${found.get(name)} is used, not ${path}`);
    else found.set(name, path);
  }
  return found;
}

// Asks the server every time, so a file that has just been replaced is seen.
async function fetchFile(path) {
  const url = IMAGES_DIR + path.split("/").map(encodeURIComponent).join("/");
  const response = await fetch(url, { cache: "no-cache" });
  if (!response.ok) throw new Error(`status ${response.status}`);
  return response;
}

// Without the index, images are looked for in the usual folders.
async function loadIndex() {
  try {
    paths = pathsByName(await (await fetchFile("index.json")).json());
  } catch (error) {
    console.warn(`Index of images not loaded (${error.message})`);
  }
}

// Returns an image, or null if there is none with that name. Call after loadSprites.
export async function fetchSprite(name) {
  const usual = FOLDERS.map((folder) => folder + spriteFile(name));
  for (const path of new Set([paths.get(name) ?? usual[0], ...usual])) {
    try {
      const image = await createImageBitmap(await (await fetchFile(path)).blob());
      return image;
    } catch {
      // It may be in the next one.
    }
  }
  return null;
}

async function loadSprite(name) {
  const image = await fetchSprite(name);
  if (image) images.set(name, image);
  else console.warn(`Image not loaded: ${spriteFile(name)}`);
}

// The game goes on without the ones that fail: a pink and black square is seen instead.
export async function loadSprites(names) {
  await loadIndex();
  await Promise.all([...new Set(names)].map(loadSprite));
}

// { "r,g,b": [r, g, b] } from { "#rrggbb": "#rrggbb" }, the old colors and the new ones.
function parseColors(colors) {
  const parse = (hex) => [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));
  return new Map(Object.entries(colors).map(([from, to]) => [parse(from).join(), parse(to)]));
}

// Changes some colors in the pixels of an image, as [r, g, b, a, r, g, b, a...]. All of them change
// at once, so two colors can be swapped. The rest of colors and the transparency stay as they are.
export function recolorPixels(pixels, colors) {
  const parsed = parseColors(colors);
  for (let i = 0; i < pixels.length; i += 4) {
    const color = parsed.get(`${pixels[i]},${pixels[i + 1]},${pixels[i + 2]}`);
    if (color) pixels.set(color, i);
  }
}

// Makes a copy of a loaded image with other colors, under another name. The file is not changed.
export function recolorSprite(name, newName, colors) {
  const image = imageOf(name);
  if (!image) return;
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(image, 0, 0);
  const data = context.getImageData(0, 0, canvas.width, canvas.height);
  recolorPixels(data.data, colors);
  context.putImageData(data, 0, 0);
  images.set(newName, canvas);
}

function drawMissing(context, x, y, size) {
  const half = size / 2;
  for (const [column, row] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    context.fillStyle = MISSING_COLORS[(column + row) % 2];
    context.fillRect(x + column * half, y + row * half, half, half);
  }
}

// The picture to show in the window of an event, given its `sprite`: the default one if the event
// has none or its file is missing. Without the default one either, the `sprite` as it is.
export function eventPicture(sprite, isLoaded = hasSprite) {
  const hasPicture = sprite && sprite !== NO_PICTURE && isLoaded(sprite);
  return !hasPicture && isLoaded(DEFAULT_EVENT_SPRITE) ? DEFAULT_EVENT_SPRITE : sprite;
}

// Draws an image in a square, centered and with its own proportions. It fills the square
// or, with a `limit`, is enlarged the whole number of times that is closest to filling it
// without going over the limit, so all its pixels look the same size.
export function drawSprite(context, name, x, y, size, limit = null, isMirrored = false) {
  const image = imageOf(name);
  if (!image) {
    drawMissing(context, x, y, size);
    return;
  }
  const side = Math.max(image.width, image.height);
  let scale = size / side;
  if (limit !== null && scale >= 1) {
    const nearest = Math.round(scale);
    scale = nearest * side <= limit ? nearest : Math.floor(scale);
  }
  // Rounded to whole pixels, so the edges are never blurry.
  const width = Math.round(image.width * scale);
  const height = Math.round(image.height * scale);
  const left = Math.round(x + (size - width) / 2);
  const top = Math.round(y + (size - height) / 2);
  // Enlarged pixels stay sharp; an image that is reduced is smoothed.
  context.imageSmoothingEnabled = scale < 1;
  context.imageSmoothingQuality = "high";
  if (!isMirrored) {
    context.drawImage(image, left, top, width, height);
    return;
  }
  context.save();
  context.translate(left + width, top);
  context.scale(-1, 1);
  context.drawImage(image, 0, 0, width, height);
  context.restore();
}

// Draws an image over a whole tile, so it meets the ones of the tiles around it.
export function drawTile(context, name, left, top, width, height) {
  const image = imageOf(name);
  if (!image) {
    drawMissing(context, left, top, width);
    return;
  }
  context.imageSmoothingEnabled = width < image.width;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, left, top, width, height);
}

// A square picture for lists and tooltips. `size` is in CSS pixels.
export function createIcon(name, size) {
  const canvas = document.createElement("canvas");
  canvas.className = "icon-picture";
  canvas.width = canvas.height = Math.round(size * (window.devicePixelRatio || 1));
  canvas.style.width = canvas.style.height = `${size}px`;
  canvas.setAttribute("aria-hidden", "true");
  drawSprite(canvas.getContext("2d"), name, 0, 0, canvas.width, canvas.width);
  return canvas;
}

// --- Picture of a scene ---------------------------------------------------

// Everything is enlarged a whole number of times, counted in pixels of the screen: in CSS
// pixels, it would be uneven on a screen with scaling, such as 125% on Windows.

// Landscapes are made to be this wide, and the window is as wide as one of them.
const LANDSCAPE_WIDTH = 160;
const LANDSCAPE_HEIGHT = 90;
const LANDSCAPE_TIMES = 3;
// From these proportions on, an image that is not a figure is a landscape.
const LANDSCAPE_RATIO = 4 / 3;
// Figures are objects, such as 8x8 or 16x8, and characters, such as 32x32 or 64x32.
// This is their largest side.
const MAX_FIGURE_SIDE = 64;
// From this largest side on, a figure is a character.
const MIN_CHARACTER_SIDE = 32;
// The shortest side of a figure is shown at about this size, in CSS pixels.
const FIGURE_SIZE = 128;
// A character goes to the right of the choices if there is room for both, at these sizes at
// least. Otherwise, it goes over the text, like an object. In CSS pixels.
const MIN_BESIDE_SIZE = 64;
const MIN_CHOICES_WIDTH = 208;
// Part of the height of the screen that a picture can take when it is over the text.
const MAX_HEIGHT = 0.5;
// On a screen wider than this, the one of a phone, the window of a scene has two sides: the picture,
// which never moves, and a column with everything else, which scrolls if it does not fit.
const MAX_NARROW_SCREEN = 820;
// There, landscapes and figures are up to this many times as large as on a phone.
const WIDE_TIMES = 2;
// The column is about half as wide as a landscape, within these limits. In CSS pixels.
const SIDE_WIDTH = { min: 300, max: 480 };
// Least height of that window, if the screen allows it, for the column to be readable next to a small
// landscape. In CSS pixels.
const MIN_WINDOW_HEIGHT = 400;
// Left around the window, in CSS pixels.
const WINDOW_MARGIN = 24;

// From pixels of the screen to CSS ones. Browsers cut them to 1/64, which would lose a pixel.
const toCss = (pixels, ratio) => `${Math.ceil((pixels / ratio) * 64) / 64}px`;

// Puts an image on a canvas, to be shown with fitPicture. Returns false if it is missing.
export function showPicture(canvas, name) {
  const image = imageOf(name);
  canvas.width = image?.width ?? 8;
  canvas.height = image?.height ?? 8;
  const context = canvas.getContext("2d");
  if (image) context.drawImage(image, 0, 0);
  else drawMissing(context, 0, 0, canvas.width);
  return image !== undefined;
}

function setPictureSize(canvas, times, ratio) {
  canvas.style.width = toCss(canvas.width * times, ratio);
  canvas.style.height = toCss(canvas.height * times, ratio);
  // Enlarged pixels stay sharp; an image that is reduced is smoothed.
  canvas.style.imageRendering = times >= 1 ? "pixelated" : "auto";
}

// The two sides. `frame` is what the border of the window takes, in CSS pixels. A figure goes in the
// middle of the place of a landscape, so the window has the same size in every scene.
function fitInSides(canvas, dialog, { ratio, frame, isLandscape }) {
  const available = innerWidth - WINDOW_MARGIN - frame;
  const heightRoom = innerHeight - WINDOW_MARGIN - frame;
  const landscapeTimes = Math.max(1, Math.floor(ratio * Math.min(
    LANDSCAPE_TIMES * WIDE_TIMES,
    (available - SIDE_WIDTH.min) / LANDSCAPE_WIDTH,
    heightRoom / LANDSCAPE_HEIGHT,
  )));
  const place = {
    width: (LANDSCAPE_WIDTH * landscapeTimes) / ratio,
    height: (LANDSCAPE_HEIGHT * landscapeTimes) / ratio,
  };
  const side = Math.floor(Math.min(
    available - place.width, Math.max(SIDE_WIDTH.min, Math.min(SIDE_WIDTH.max, place.width / 2)),
  ));
  const height = Math.max(place.height, Math.min(MIN_WINDOW_HEIGHT, heightRoom));
  dialog.style.setProperty("--picture-width", toCss(place.width * ratio, ratio));
  dialog.style.setProperty("--scene-height", toCss(height * ratio, ratio));
  dialog.style.width = toCss((place.width + side + frame) * ratio, ratio);

  const { width, height: pictureHeight } = canvas;
  const largest = Math.min(place.width / width, place.height / pictureHeight);
  const wanted = isLandscape
    ? largest : Math.max(1, FIGURE_SIZE / Math.min(width, pictureHeight)) * WIDE_TIMES;
  const scale = Math.min(wanted, largest) * ratio;
  setPictureSize(canvas, scale >= 1 ? Math.floor(scale) : scale, ratio);
}

// Sets the size of the window and the size and place of the picture in it. Call it with the window open.
export function fitPicture(canvas, dialog) {
  const ratio = window.devicePixelRatio || 1;
  const { width, height } = canvas;
  const isLandscape = width / height >= LANDSCAPE_RATIO && width > MAX_FIGURE_SIDE;
  const isCharacter = !isLandscape && Math.max(width, height) >= MIN_CHARACTER_SIDE;
  const hasSides = !canvas.hidden && innerWidth > MAX_NARROW_SCREEN;
  dialog.classList.toggle("in-sides", hasSides);
  // What follows depends on the class above.
  const style = getComputedStyle(dialog);
  const frame = ["paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth"]
    .reduce((sum, side) => sum + parseFloat(style[side]), 0);
  if (hasSides) {
    dialog.classList.remove("picture-beside");
    fitInSides(canvas, dialog, { ratio, frame, isLandscape });
    return;
  }

  const available = (innerWidth - WINDOW_MARGIN - frame) * ratio;
  const gap = parseFloat(style.getPropertyValue("--picture-gap"));
  const windowTimes = Math.round(LANDSCAPE_TIMES * ratio);
  const fittingTimes = Math.max(1, Math.min(windowTimes, Math.floor(available / LANDSCAPE_WIDTH)));
  // On a small screen, a character and the choices need all the width there is.
  const room = isCharacter
    ? Math.min(LANDSCAPE_WIDTH * windowTimes, Math.floor(available)) : LANDSCAPE_WIDTH * fittingTimes;
  dialog.style.width = toCss(room + frame * ratio, ratio);

  const normal = isLandscape
    ? room / width : Math.max(1, FIGURE_SIZE / Math.min(width, height)) * ratio;
  const timesIn = (space) => {
    const scale = Math.min(normal, space / width, (innerHeight * MAX_HEIGHT * ratio) / height);
    return scale >= 1 ? Math.floor(scale) : scale;
  };
  const timesBeside = timesIn(Math.max(0, room - (MIN_CHOICES_WIDTH + gap) * ratio));
  const isBeside = !canvas.hidden && isCharacter
    && Math.min(width, height) * timesBeside >= MIN_BESIDE_SIZE * ratio;
  const times = isBeside ? timesBeside : timesIn(room);
  dialog.classList.toggle("picture-beside", isBeside);
  setPictureSize(canvas, times, ratio);
}
