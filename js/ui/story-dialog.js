// Window to read the story of the adventure, save it as a file or copy it.

import { create } from "./dom.js";
import { t } from "./i18n.js";
import { saveTextFile } from "./save-file.js";

const twoDigits = (number) => String(number).padStart(2, "0");

export class StoryDialog {
  constructor(dialog) {
    this.dialog = dialog;
    this.title = create("h2", { id: "story-title" });
    this.text = create("pre", { tabIndex: 0 });
    this.status = create("p", { className: "story-status" });
    this.status.setAttribute("role", "status");
    this.closeButton = create("button", { type: "button" });
    this.copyButton = create("button", { type: "button" });
    this.saveButton = create("button", { type: "button", className: "primary" });
    dialog.setAttribute("aria-labelledby", "story-title");
    dialog.append(this.title, this.text, this.status, create(
      "div", { className: "dialog-actions" }, this.closeButton, this.copyButton, this.saveButton,
    ));
    this.closeButton.addEventListener("click", () => dialog.close());
    this.copyButton.addEventListener("click", () => this.copy());
    this.saveButton.addEventListener("click", () => this.save());
  }

  // `write` receives a date and returns the story. Resolves when it is closed.
  open(write) {
    const now = new Date();
    const language = document.documentElement.lang;
    this.text.textContent = write(now.toLocaleString(language, { dateStyle: "long", timeStyle: "short" }));
    const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(twoDigits).join("-");
    this.filename = `${t("story.filename")}_${day}_${twoDigits(now.getHours())}${twoDigits(now.getMinutes())}.txt`;
    this.title.textContent = t("story.title");
    this.status.textContent = "";
    this.closeButton.textContent = t("story.close");
    this.copyButton.textContent = t("story.copy");
    this.saveButton.textContent = t("story.save");
    this.dialog.showModal();
    // Starts at the latest events.
    this.text.scrollTop = this.text.scrollHeight;
    return new Promise((resolve) => {
      this.dialog.addEventListener("close", resolve, { once: true });
    });
  }

  async save() {
    const saved = await saveTextFile(this.filename, this.text.textContent);
    this.status.textContent = saved
      ? t("story.saved", { file: this.filename }) : t("story.save_failed");
  }

  async copy() {
    let result = "story.copied";
    try {
      await navigator.clipboard.writeText(this.text.textContent);
    } catch {
      result = "story.copy_failed";
    }
    this.status.textContent = t(result);
  }
}
