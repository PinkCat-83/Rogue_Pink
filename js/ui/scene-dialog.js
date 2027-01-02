// Window for events and endings: a picture, a text, the items at stake and the possible choices.

import { create } from "./dom.js";
import { t } from "./i18n.js";
import { createIcon, fitPicture, showPicture, spriteFile } from "./sprites.js";
import { attachTooltip, hideTooltip } from "./tooltip.js";

const NOTE_ICON_SIZE = 32;
// The items at stake are always in one line: with many of them, they are smaller.
const ITEM_SIZE = 96;
const ITEM_PIXELS = 8;

export class SceneDialog {
  constructor(dialog) {
    this.dialog = dialog;
    this.picture = create("canvas", { className: "scene-picture" });
    this.picture.setAttribute("aria-hidden", "true");
    this.missing = create("p", { className: "scene-missing" });
    this.text = create("p", { className: "scene-text", tabIndex: -1, id: "scene-text" });
    this.items = create("div", { className: "scene-items" });
    this.notes = create("ul", { className: "scene-notes" });
    this.choices = create("div", { className: "scene-choices" });
    dialog.setAttribute("aria-labelledby", "scene-text");
    // Everything but the picture, which stays in sight while this scrolls.
    this.side = create("div", { className: "scene-side" },
      this.missing, this.text, this.items, this.notes, this.choices);
    dialog.append(create("div", { className: "scene-place" }, this.picture), this.side);
    // A scene only ends by choosing something.
    dialog.addEventListener("keydown", (event) => {
      // A key still held from walking must not scroll the text.
      if (!event.repeat) this.isKeyHeld = false;
      if (event.key === "Escape" || this.isKeyHeld) event.preventDefault();
    });
    dialog.addEventListener("cancel", (event) => event.preventDefault());
    this.pictured = [];
    addEventListener("resize", () => {
      fitPicture(this.picture, dialog);
      this.showItems();
    });
  }

  // Draws the items at stake as large as they fit in one line. The window has to be open.
  showItems() {
    this.items.hidden = this.pictured.length === 0;
    if (this.items.hidden) return;
    hideTooltip();
    this.items.replaceChildren();
    const count = this.pictured.length;
    const gaps = parseFloat(getComputedStyle(this.items).columnGap) * (count - 1);
    // A whole number of times their pixels, counted in pixels of the screen, so they are sharp.
    const step = ITEM_PIXELS / (window.devicePixelRatio || 1);
    const room = Math.floor((this.items.clientWidth - gaps) / count / step) * step;
    const size = Math.max(step, Math.min(ITEM_SIZE, room));
    this.items.replaceChildren(...this.pictured.map((item) => {
      const icon = createIcon(item.sprite, size);
      attachTooltip(icon, () => item);
      return icon;
    }));
  }

  // `sprite` may be missing: then there is no picture.
  // `items` has the details of the items at stake, whose pictures go under the text.
  // `notes` is a list of { text, good, sprite, details } and `choices` one of
  // { label, hint, details }, where `details` is what its tooltip says, if any. A choice can
  // also have a `heading` to go over it, a `className` and be `disabled`.
  // Resolves with the index of the choice. The window stays open until close().
  ask({ sprite, text, items = [], notes = [], choices }) {
    this.picture.hidden = !sprite;
    this.missing.hidden = !sprite || showPicture(this.picture, sprite);
    this.missing.textContent = t("scene.missing_image", { file: sprite && spriteFile(sprite) });
    hideTooltip();
    this.text.textContent = text;
    this.pictured = items.filter((item) => item.sprite);
    this.notes.hidden = notes.length === 0;
    this.notes.replaceChildren(...notes.map((note) => {
      const item = create("li", { textContent: note.text, className: note.good ? "good" : "bad" });
      if (note.sprite) item.prepend(createIcon(note.sprite, NOTE_ICON_SIZE));
      if (note.details) attachTooltip(item, () => note.details);
      return item;
    }));
    return new Promise((resolve) => {
      this.choices.replaceChildren(...choices.flatMap((choice, index) => {
        const { label, hint, details, heading, className = "", disabled = false } = choice;
        const button = create("button", { type: "button", className, disabled },
          create("span", { textContent: label }));
        if (hint) button.append(create("em", { textContent: hint }));
        if (details) attachTooltip(button, () => details);
        button.addEventListener("click", () => resolve(index), { once: true });
        return heading ? [create("h3", { textContent: heading }), button] : [button];
      }));
      this.isKeyHeld = true;
      if (!this.dialog.open) this.dialog.showModal();
      fitPicture(this.picture, this.dialog);
      this.showItems();
      this.dialog.scrollTop = this.side.scrollTop = 0;
      // Not on a button, so a key still held from walking cannot choose.
      this.text.focus({ preventScroll: true });
    });
  }

  close() {
    hideTooltip();
    this.dialog.close();
  }
}
