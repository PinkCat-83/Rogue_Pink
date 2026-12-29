// Character creation, in two screens: name, gender and stat points in the first one,
// and traits in the second one. The player can go back and forth between them.

import { GENDERS, isValidCreation, MAX_NAME_LENGTH, randomCreation } from "../core/character.js";
import { create } from "./dom.js";
import { t } from "./i18n.js";
import { effectLines } from "./item-texts.js";
import { attachTooltip, describe, hideTooltip } from "./tooltip.js";

export class CharacterCreator {
  constructor(dialog, settings, traitList) {
    this.dialog = dialog;
    this.settings = settings;
    this.traitList = traitList;
    this.stats = Object.fromEntries(settings.stats.map((stat) => [stat, 0]));
    this.traits = [];
    this.gender = null;
    this.page = 0;
    this.find = (name) => dialog.querySelector(`[data-part="${name}"]`);
    this.find("random").addEventListener("click", () => {
      // Only changes the screen being seen.
      const { stats, traits, gender } = randomCreation(settings, traitList, {
        pick: (list) => list[Math.floor(Math.random() * list.length)],
        shuffle: (list) => list.map((value) => [Math.random(), value])
          .sort(([a], [b]) => a - b).map(([, value]) => value),
      });
      if (this.page === 0) {
        this.stats = stats;
        // The gender is kept if the player has already chosen it.
        this.gender ??= gender;
      } else {
        this.traits = traits;
      }
      this.render();
    });
    this.find("cancel").addEventListener("click", () => dialog.close());
    this.find("next").addEventListener("click", () => this.showPage(1));
    this.find("back").addEventListener("click", () => this.showPage(0));
    this.find("accept").addEventListener("click", () => {
      this.accepted = {
        name: this.find("name").value.trim().replace(/\s+/g, " "),
        gender: this.gender,
        stats: { ...this.stats },
        traits: [...this.traits],
      };
      dialog.close();
    });
    this.build();
  }

  // Resolves with the chosen { name, gender, stats, traits }, or null if it is cancelled.
  open() {
    this.accepted = null;
    this.dialog.showModal();
    this.showPage(0);
    return new Promise((resolve) => {
      this.dialog.addEventListener("close", () => {
        hideTooltip();
        resolve(this.accepted);
      }, { once: true });
    });
  }

  // The title gets the focus because the button just pressed disappears.
  showPage(page) {
    this.page = page;
    hideTooltip();
    this.render();
    this.find("pages").scrollTop = 0;
    this.dialog.querySelector("h2").focus();
  }

  // Rows are built once, so buttons keep the focus while points change.
  build() {
    this.find("name").maxLength = MAX_NAME_LENGTH;
    this.genderRows = GENDERS.map((gender) => {
      const input = create("input", { type: "radio", name: "gender" });
      const name = create("span");
      input.addEventListener("change", () => {
        this.gender = gender;
        this.render();
      });
      this.find("genders").append(create("label", {}, input, name));
      return { gender, input, name };
    });
    this.statRows = this.settings.stats.map((stat) => {
      const name = create("span");
      attachTooltip(name, () => describe(`stat.${stat}`));
      const less = create("button", { type: "button", className: "icon", textContent: "−" });
      const more = create("button", { type: "button", className: "icon", textContent: "+" });
      const value = create("output");
      const pips = create("span", { className: "pips" });
      less.addEventListener("click", () => this.changeStat(stat, -1));
      more.addEventListener("click", () => this.changeStat(stat, 1));
      this.find("stats").append(create("li", {}, name, pips, less, value, more));
      return { stat, name, less, more, value, pips };
    });
    this.traitRows = this.traitList.map(({ id, effects }) => {
      const input = create("input", { type: "checkbox" });
      const name = create("b");
      const description = create("span");
      const benefit = create("span", { className: "benefit" });
      input.addEventListener("change", () => {
        this.traits = input.checked
          ? [...this.traits, id] : this.traits.filter((other) => other !== id);
        this.render();
      });
      this.find("traits").append(
        create("li", {}, create("label", {}, input, create("span", {}, name, description, benefit))),
      );
      return { id, effects, input, name, description, benefit };
    });
  }

  get pointsLeft() {
    return this.settings.stat_points
      - Object.values(this.stats).reduce((sum, value) => sum + value, 0);
  }

  changeStat(stat, amount) {
    const next = this.stats[stat] + amount;
    if (next < 0 || next > this.settings.max_per_stat || amount > this.pointsLeft) return;
    this.stats[stat] = next;
    this.render();
  }

  // What the player still has to do on the first screen, told on the second one.
  get missingText() {
    const missing = [];
    if (!this.gender) missing.push(t("creator.missing_gender"));
    if (this.pointsLeft > 0) missing.push(t("creator.missing_points", { n: this.pointsLeft }));
    return missing.length > 0 ? t("creator.missing", { list: missing.join(", ") }) : "";
  }

  // Limits use aria-disabled instead of disabled, so the focus is not lost.
  render() {
    const { settings, pointsLeft } = this;
    const traitsLeft = settings.traits_to_choose - this.traits.length;
    const pages = [...this.find("pages").children];
    const isFirst = this.page === 0;
    // Hidden with CSS, so on a wide screen the dialog keeps its size.
    pages.forEach((element, index) => { element.inert = index !== this.page; });
    this.find("page-number").textContent = t("creator.page", { n: this.page + 1, total: pages.length });
    this.find("cancel").hidden = this.find("next").hidden = !isFirst;
    this.find("back").hidden = this.find("accept").hidden = isFirst;
    this.find("missing").textContent = isFirst ? "" : this.missingText;
    this.find("name").placeholder = t("creator.default_name");
    this.find("gender-hint").textContent = t(this.gender ? "creator.gender_use" : "creator.gender_missing");
    for (const { gender, input, name } of this.genderRows) {
      input.checked = this.gender === gender;
      name.textContent = t(`gender.${gender}`);
    }
    this.find("points").textContent = t("creator.points", { n: pointsLeft });
    this.find("traits-left").textContent = t("creator.traits_left", { n: traitsLeft });
    for (const { stat, name, less, more, value, pips } of this.statRows) {
      const amount = this.stats[stat];
      name.textContent = t(`stat.${stat}`);
      value.textContent = amount;
      pips.replaceChildren(...Array.from({ length: settings.max_per_stat }, (_, index) =>
        create("i", { className: index < amount ? "full" : "" })));
      less.setAttribute("aria-label", t("creator.less", { stat: name.textContent }));
      more.setAttribute("aria-label", t("creator.more", { stat: name.textContent }));
      less.setAttribute("aria-disabled", amount === 0);
      more.setAttribute("aria-disabled", amount === settings.max_per_stat || pointsLeft === 0);
    }
    for (const { id, effects, input, name, description, benefit } of this.traitRows) {
      input.checked = this.traits.includes(id);
      input.disabled = !input.checked && traitsLeft === 0;
      name.textContent = t(`trait.${id}.name`);
      description.textContent = t(`trait.${id}.description`);
      benefit.textContent = effectLines(effects).join(", ");
    }
    this.find("accept").disabled = !isValidCreation(settings, this);
  }
}
