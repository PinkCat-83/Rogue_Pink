// Takes away what the browser does with a double click: selecting the word or the paragraph under
// the mouse. The second click still counts as a click, so pressing a button fast works as always.

// These need every press: to select what is written, to open a list or to drag a slider.
const FORM_FIELDS = "input, select, textarea";

export function preventDoubleClick() {
  addEventListener("mousedown", (event) => {
    // `detail` is how many clicks in a row this one makes.
    if (event.detail > 1 && !event.target.closest?.(FORM_FIELDS)) event.preventDefault();
  });
}
