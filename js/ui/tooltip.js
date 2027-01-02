// Box with the details of whatever is under the mouse or has the focus.

import { create } from "./dom.js";
import { hasText, t } from "./i18n.js";
import { createIcon } from "./sprites.js";

const GAP = 6;
const PICTURE_SIZE = 64;

let box;

function show(element, { title, sprite, category, description, lines = [], action }) {
  if (!box) {
    box = create("div", { id: "tooltip", role: "tooltip" });
    // A popover is also seen over the open dialogs.
    box.popover = "manual";
    document.body.append(box);
  }
  box.replaceChildren(create("b", { textContent: title }));
  if (sprite || category) {
    const head = create("div", { className: "tooltip-head" });
    if (sprite) head.append(createIcon(sprite, PICTURE_SIZE));
    if (category) head.append(create("span", { className: "tooltip-category", textContent: category }));
    box.prepend(head);
  }
  if (description) box.append(create("p", { textContent: description }));
  if (lines.length > 0) {
    box.append(create("ul", {}, ...lines.map((line) => create("li", { textContent: line }))));
  }
  if (action) box.append(create("p", { className: "tooltip-action", textContent: action }));
  box.hidePopover();
  box.showPopover();
  const target = element.getBoundingClientRect();
  const { width, height } = box.getBoundingClientRect();
  const below = target.bottom + GAP;
  const fitsBelow = below + height <= innerHeight;
  box.style.left = `${Math.max(GAP, Math.min(target.left, innerWidth - width - GAP))}px`;
  box.style.top = `${fitsBelow ? below : Math.max(GAP, target.top - height - GAP)}px`;
}

export function hideTooltip() {
  box?.hidePopover();
}

// Details of a stat or a trait. Its description, if any, is `<key>.description`.
export const describe = (nameKey, key = nameKey) => ({
  title: t(nameKey),
  description: hasText(`${key}.description`) ? t(`${key}.description`) : "",
});

// `getDetails` returns { title, sprite, category, description, lines, action }, in the current
// language. `category` goes at the top right corner and `action` tells what the player can do
// with it.
export function attachTooltip(element, getDetails) {
  element.classList.add("has-tooltip");
  element.setAttribute("aria-describedby", "tooltip");
  // On a touch screen, a tap gives it the focus.
  if (element.tabIndex < 0) element.tabIndex = 0;
  for (const name of ["pointerenter", "focus"]) {
    element.addEventListener(name, () => show(element, getDetails()));
  }
  for (const name of ["pointerleave", "blur"]) element.addEventListener(name, hideTooltip);
}
