// Window for events and endings: a picture, a text and the possible choices.

import { create } from "./dom.js";
import { t } from "./i18n.js";
import { createIcon, fitPicture, showPicture, spriteFile } from "./sprites.js";
import { attachTooltip, hideTooltip } from "./tooltip.js";

const NOTE_ICON_SIZE = 32;

export class SceneDialog {
  constructor(dialog) {
    this.dialog = dialog;
    this.picture = create("canvas", { className: "scene-picture" });
    this.picture.setAttribute("aria-hidden", "true");
    this.missing = create("p", { className: "scene-missing" });
    this.text = create("p", { className: "scene-text", tabIndex: -1, id: "scene-text" });
    this.notes = create("ul", { className: "scene-notes" });
    this.choices = create("div", { className: "scene-choices" });
    dialog.setAttribute("aria-labelledby", "scene-text");
    dialog.append(this.picture, this.missing, this.text, this.notes, this.choices);
    // A scene only ends by choosing something.
    dialog.addEventListener("keydown", (event) => {
      if (event.key === "Escape") event.preventDefault();
    });
    dialog.addEventListener("cancel", (event) => event.preventDefault());
    addEventListener("resize", () => fitPicture(this.picture, dialog));
  }

  // `sprite` may be missing: then there is no picture.
  // `notes` is a list of { text, good, sprite, details } and `choices` one of
  // { label, hint, details }, where `details` is what its tooltip says, if any. A choice can
  // also have a `heading` to go over it, a `className` and be `disabled`.
  // Resolves with the index of the choice. The window stays open until close().
  ask({ sprite, text, notes = [], choices }) {
    this.picture.hidden = !sprite;
    this.missing.hidden = !sprite || showPicture(this.picture, sprite);
    this.missing.textContent = t("scene.missing_image", { file: sprite && spriteFile(sprite) });
    hideTooltip();
    this.text.textContent = text;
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
      if (!this.dialog.open) this.dialog.showModal();
      fitPicture(this.picture, this.dialog);
      // Not on a button, so a key still held from walking cannot choose.
      this.text.focus();
    });
  }

  close() {
    hideTooltip();
    this.dialog.close();
  }
}
