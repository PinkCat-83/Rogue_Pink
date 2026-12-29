// Shows the character while playing: resources over the map, the rest beside it.

import { isUseful } from "../core/item-use.js";
import { create } from "./dom.js";
import { t } from "./i18n.js";
import { effectLines, itemDetails, itemTitle } from "./item-texts.js";
import { createIcon } from "./sprites.js";
import { attachTooltip, describe, hideTooltip } from "./tooltip.js";

const ICON_SIZE = 32;
// Whether the main way to point is a finger. The styles show the buttons by the same rule.
const isTouch = () => matchMedia("(hover: none)").matches;
const actionText = (isWorthIt) => {
  if (isTouch()) return isWorthIt ? "" : t("sheet.useless");
  return t(isWorthIt ? "sheet.use" : "sheet.use_useless");
};
const METERS = ["health", "sanity", "food"];

export function renderResources(container, character, floorNumber) {
  container.replaceChildren(
    ...METERS.map((resource) => {
      const value = character[resource];
      const highest = character.highest[resource];
      const meter = create("div", { className: `meter ${resource}` },
        create("span", { textContent: t(`resource.${resource}`) }),
        create("b", { textContent: `${value} / ${highest}` }));
      meter.style.setProperty("--level", value / highest);
      meter.classList.toggle("low", value <= character.settings[resource] * 0.25);
      return meter;
    }),
    create("div", { className: "meter" },
      create("span", { textContent: t("resource.floor") }),
      create("b", { textContent: floorNumber })),
    create("div", { className: "meter gold" },
      create("span", { textContent: t("resource.gold") }),
      create("b", { textContent: character.gold })),
  );
}

// `onUse` is called with the item that the player wants to use.
export function renderSheet(container, character, onUse) {
  // Its item may be about to disappear.
  hideTooltip();
  const section = (title, ...rows) => create("section", {},
    create("h2", { textContent: title }), create("ul", {}, ...rows));
  const row = (name, value = "", className = "") => create("li", { className },
    create("span", {}, name), create("b", {}, value));
  const nameWithIcon = (item) => {
    const name = create("span", { className: "item-name" });
    if (item.sprite) name.append(createIcon(item.sprite, ICON_SIZE));
    name.append(itemTitle(item));
    return name;
  };
  const withDetails = (element, getDetails) => {
    attachTooltip(element, getDetails);
    return element;
  };
  // A carried item. Its menu, opened with the right button or the menu key, is to use it.
  // Touch screens, where there may be no menu, get a button.
  const itemRow = (item, name, value) => {
    const element = withDetails(row(name, value), () => ({
      ...itemDetails(item),
      action: item.usable && actionText(isUseful(item, character)),
    }));
    if (item.usable) {
      const button = create("button", {
        type: "button", className: "use-button", textContent: t("sheet.use_button"),
      });
      button.setAttribute("aria-label", t("scene.use_item", { item: itemTitle(item) }));
      button.addEventListener("click", () => onUse(item));
      element.append(button);
    }
    element.classList.toggle("usable", item.usable !== undefined);
    element.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      onUse(item);
    });
    return element;
  };

  const { inventorySlots } = character;
  const items = Array.from({ length: inventorySlots }, (_, index) => {
    const item = character.items[index];
    if (!item) return row(t("sheet.empty_slot"), "", "empty");
    const uses = Number.isFinite(item.usesLeft) ? t("sheet.uses", { n: item.usesLeft }) : "";
    return itemRow(item, nameWithIcon(item), uses);
  });
  const jewels = Object.entries(character.settings.jewel_slots).flatMap(([slot, amount]) => {
    const worn = character.jewels.filter((jewel) => jewel.slot === slot);
    return Array.from({ length: amount }, (_, index) => (worn[index]
      ? itemRow(worn[index], t(`slot.${slot}`), nameWithIcon(worn[index]))
      : row(t(`slot.${slot}`), t("sheet.no_jewel"), "empty")));
  });

  container.replaceChildren(
    section(t("sheet.stats"), ...character.settings.stats.map(
      (stat) => withDetails(
        row(t(`stat.${stat}`), character.stats[stat]), () => describe(`stat.${stat}`),
      ),
    )),
    section(t("sheet.traits"), ...character.traits.map(({ id, effects }) => withDetails(
      row(t(`trait.${id}.name`)), () => ({
        ...describe(`trait.${id}.name`, `trait.${id}`), lines: effectLines(effects),
      }),
    ))),
    section(t("sheet.items", { n: character.items.length, max: inventorySlots }), ...items),
    section(t("sheet.jewels"), ...jewels),
  );
}
