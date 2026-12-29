// Images of the game: PNG files of any size, in content/images/ or in any folder inside it.
// Events and items name theirs in `sprite`, without folder or extension: "chest" is chest.png.
// Events can also name the one that shows them on the map, in `icon`.

// The ones the game uses by itself, besides those of events and items.
export const GAME_SPRITES = ["start", "exit", "event", "obstacle", "tombstone"];

const IMAGES_DIR = "content/images/";
// Where an image is looked for when it is not where index.json says, because it was moved
// after writing it. The last one is content/images/ itself.
const FOLDERS = ["icons/", "objects/", "characters/", "landscapes/", ""];

const MISSING_COLORS = ["#ff4fa3", "#000000"];

// { name: ImageBitmap }. The ones that could not be loaded are left out.
const images = new Map();

// { name: path in content/images/ }, from index.json.
let paths = new Map();

export const spriteFile = (name) => `${name}.png`;

const imageOf = (name) => images.get(name);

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
      // Its folder tells how it is shown in the window of an event.
      paths.set(name, path);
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

function drawMissing(context, x, y, size) {
  const half = size / 2;
  for (const [column, row] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    context.fillStyle = MISSING_COLORS[(column + row) % 2];
    context.fillRect(x + column * half, y + row * half, half, half);
  }
}

// Draws an image in a square, centered and with its own proportions. It fills the square
// or, with a `limit`, is enlarged the whole number of times that is closest to filling it
// without going over the limit, so all its pixels look the same size.
export function drawSprite(context, name, x, y, size, limit = null) {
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
// Part of the height of the screen that a picture can take.
const MAX_HEIGHT = 0.5;
// With a landscape or a character, on a screen wider than this, the one of a phone, the window has
// two columns: the picture with the text under it, and the choices. An image of these folders is
// one of them whatever its size. On such a screen, every picture is WIDE_TIMES as large.
const COLUMN_FOLDERS = ["characters/", "landscapes/"];
const MAX_NARROW_SCREEN = 820;
const WIDE_TIMES = 2;
// Width of the column of the choices and the least one of the picture. In CSS pixels.
const CHOICES_COLUMN = { min: 280, max: 400 };
const MIN_PICTURE_COLUMN = 480;
// Height kept for the text under the picture, in CSS pixels.
const TEXT_HEIGHT = 180;
// Left around the window, in CSS pixels.
const WINDOW_MARGIN = 24;

// From pixels of the screen to CSS ones. Browsers cut them to 1/64, which would lose a pixel.
const toCss = (pixels, ratio) => `${Math.ceil((pixels / ratio) * 64) / 64}px`;

// Puts an image on a canvas, to be shown with fitPicture. Returns false if it is missing.
export function showPicture(canvas, name) {
  const image = imageOf(name);
  canvas.width = image?.width ?? 8;
  canvas.height = image?.height ?? 8;
  canvas.dataset.path = paths.get(name) ?? "";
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

// Two columns. `frame` is what the padding and the border of the window take, and `gap` goes
// between the columns, both in CSS pixels.
function fitInColumns(canvas, dialog, { ratio, frame, gap, isLandscape }) {
  const { width, height } = canvas;
  const available = innerWidth - WINDOW_MARGIN - frame;
  const pictureRoom = available - gap - CHOICES_COLUMN.min;
  const heightRoom = Math.max(
    innerHeight * MAX_HEIGHT, innerHeight - WINDOW_MARGIN - frame - TEXT_HEIGHT,
  );
  const wanted = WIDE_TIMES * (isLandscape
    ? (LANDSCAPE_WIDTH * LANDSCAPE_TIMES) / width : Math.max(1, FIGURE_SIZE / Math.min(width, height)));
  const scale = Math.min(wanted, pictureRoom / width, heightRoom / height) * ratio;
  const times = scale >= 1 ? Math.floor(scale) : scale;
  const column = Math.max((width * times) / ratio, Math.min(MIN_PICTURE_COLUMN, pictureRoom));
  const choices = Math.min(CHOICES_COLUMN.max, available - gap - column);
  dialog.style.setProperty("--choices-width", `${Math.floor(choices)}px`);
  dialog.style.width = toCss((column + gap + Math.floor(choices) + frame) * ratio, ratio);
  setPictureSize(canvas, times, ratio);
}

// Sets the width of the window and the size and place of the picture in it. Call it with the window
// open and its texts written, because a large picture is reduced if they would not fit.
export function fitPicture(canvas, dialog) {
  const ratio = window.devicePixelRatio || 1;
  const style = getComputedStyle(dialog);
  const frame = ["paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth"]
    .reduce((sum, side) => sum + parseFloat(style[side]), 0);
  const available = (innerWidth - WINDOW_MARGIN - frame) * ratio;
  const { width, height } = canvas;
  const isLandscape = width / height >= LANDSCAPE_RATIO && width > MAX_FIGURE_SIDE;
  const isCharacter = !isLandscape && Math.max(width, height) >= MIN_CHARACTER_SIDE;

  const goesInColumns = isLandscape || isCharacter
    || COLUMN_FOLDERS.some((folder) => canvas.dataset.path.startsWith(folder));
  const isInColumns = !canvas.hidden && goesInColumns && innerWidth > MAX_NARROW_SCREEN;
  dialog.classList.toggle("in-columns", isInColumns);
  // It depends on the class above.
  const gap = parseFloat(style.getPropertyValue("--picture-gap"));
  if (isInColumns) {
    dialog.classList.remove("picture-beside");
    fitInColumns(canvas, dialog, { ratio, frame, gap, isLandscape });
    return;
  }

  const windowTimes = Math.round(LANDSCAPE_TIMES * ratio);
  const fittingTimes = Math.max(1, Math.min(windowTimes, Math.floor(available / LANDSCAPE_WIDTH)));
  // On a small screen, a character and the choices need all the width there is.
  const room = isCharacter
    ? Math.min(LANDSCAPE_WIDTH * windowTimes, Math.floor(available)) : LANDSCAPE_WIDTH * fittingTimes;
  dialog.style.width = toCss(room + frame * ratio, ratio);

  const normal = isLandscape
    ? room / width : Math.max(1, FIGURE_SIZE / Math.min(width, height)) * ratio;
  const timesIn = (space, wanted = normal) => {
    const scale = Math.min(wanted, space / width, (innerHeight * MAX_HEIGHT * ratio) / height);
    return scale >= 1 ? Math.floor(scale) : scale;
  };
  const timesBeside = timesIn(Math.max(0, room - (MIN_CHOICES_WIDTH + gap) * ratio));
  const isBeside = !canvas.hidden && isCharacter
    && Math.min(width, height) * timesBeside >= MIN_BESIDE_SIZE * ratio;
  const times = isBeside ? timesBeside : timesIn(room);
  dialog.classList.toggle("picture-beside", isBeside);
  if (canvas.hidden || innerWidth <= MAX_NARROW_SCREEN) {
    setPictureSize(canvas, times, ratio);
    return;
  }
  // An object on a computer.
  const largest = timesIn(room, normal * WIDE_TIMES);
  setPictureSize(canvas, largest, ratio);
  const excess = (dialog.scrollHeight - dialog.clientHeight) * ratio;
  if (excess > 0) {
    setPictureSize(canvas, Math.max(times, Math.floor(largest - excess / height)), ratio);
  }
}
