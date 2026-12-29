// Form to try other floor settings. Fields come from the JSON file itself, so a
// new setting shows up here without touching this code.

import { validateFloorConfig } from "../core/floor-config.js";
import { t } from "./i18n.js";

export class SettingsPanel {
  constructor(container, errorBox) {
    this.container = container;
    this.errorBox = errorBox;
    this.floor = 1;
  }

  render(config) {
    this.floor = config.floor;
    this.container.replaceChildren(
      ...Object.entries(config).filter(([key]) => key !== "floor").map(([key, value]) => {
        const label = document.createElement("label");
        const text = document.createElement("span");
        const input = document.createElement("input");
        text.textContent = t(`config.${key}`);
        label.title = key;
        input.id = `config-${key}`;
        input.name = key;
        if (typeof value === "boolean") {
          input.type = "checkbox";
          input.checked = value;
        } else {
          input.type = "number";
          input.min = "0";
          input.step = key.endsWith("_chance") ? "0.05" : "1";
          input.value = value;
        }
        label.append(text, input);
        return label;
      }),
    );
  }

  read() {
    const config = { floor: this.floor };
    for (const input of this.container.querySelectorAll("input")) {
      config[input.name] = input.type === "checkbox" ? input.checked : input.valueAsNumber;
    }
    return config;
  }

  // Returns the settings when they are valid; otherwise shows why and returns null.
  readValid() {
    const config = this.read();
    const problems = validateFloorConfig(config);
    const named = (name) => (name ? t(`config.${name}`) : "");
    this.showErrors(problems.map(({ key, params }) => t(key, {
      ...params, field: named(params.field), other: named(params.other),
    })));
    return problems.length === 0 ? config : null;
  }

  showErrors(messages) {
    this.errorBox.textContent = messages.join("\n");
    this.errorBox.hidden = messages.length === 0;
  }
}
