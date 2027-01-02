// Texts. Every text is written in all the languages in the same place of the
// data files: { "es": "Hola", "en": "Hello" }. A text can also be a list of them:
// variants to choose from.

export const LANGUAGES = { es: "Español", en: "English" };

// Shown when a text is not translated to the current language.
const FALLBACK_LANGUAGE = "es";

const texts = new Map();
let language = FALLBACK_LANGUAGE;

// Texts of the interface: { key: { es, en } }.
export function addInterfaceTexts(entries) {
  for (const [key, translations] of Object.entries(entries)) texts.set(key, translations);
}

// Texts of items, traits and events, found next to their rules. Their keys are
// made of ids: "item.rope", "event.old_fountain.drink.label"...
export function addContentTexts({ items, traits, events }) {
  for (const { id, name, description, usable } of items) {
    texts.set(`item.${id}`, name);
    if (description) texts.set(`item.${id}.description`, description);
    for (const [index, { text }] of [usable ?? []].flat().entries()) {
      if (text) texts.set(`item.${id}.use.${index}`, text);
    }
  }
  for (const { id, name, description } of traits) {
    texts.set(`trait.${id}.name`, name);
    texts.set(`trait.${id}.description`, description);
  }
  for (const event of events) {
    texts.set(`event.${event.id}.text`, event.text);
    // What is chosen with an item has its own id and its own texts.
    for (const option of event.options.flatMap((option) => [option, ...(option.with_item ?? [])])) {
      const key = `event.${event.id}.${option.id}`;
      texts.set(`${key}.label`, option.label);
      for (const outcome of ["success", "failure", "result"]) {
        if (option[outcome]) texts.set(`${key}.${outcome}`, option[outcome].text);
      }
    }
  }
}

export function setLanguage(code) {
  language = code;
  document.documentElement.lang = code;
}

// Such as "luck and strength". In Spanish, "y" turns into "e" when it has to.
export const listText = (words) => new Intl.ListFormat(language, { type: "conjunction" }).format(words);

export const hasText = (key) => texts.has(key);

const variantsOf = (key) => [texts.get(key) ?? []].flat();

export const countVariants = (key) => variantsOf(key).length;

// A missing text shows its key, so it is easy to spot.
export function t(key, params = {}, variant = 0) {
  const variants = variantsOf(key);
  const translations = variants[variant] ?? variants[0];
  const text = translations?.[language] ?? translations?.[FALLBACK_LANGUAGE] ?? key;
  return text.replace(/\{(\w+)\}/g, (match, name) => params[name] ?? match);
}

// Fills every element marked with data-i18n (text) or data-i18n-label (aria-label).
// In developer mode, data-i18n-dev replaces the text of data-i18n.
export function translatePage(isDevMode) {
  for (const element of document.querySelectorAll("[data-i18n]")) {
    const { i18n, i18nDev } = element.dataset;
    element.textContent = t((isDevMode && i18nDev) || i18n);
  }
  for (const element of document.querySelectorAll("[data-i18n-label]")) {
    element.setAttribute("aria-label", t(element.dataset.i18nLabel));
    element.title = t(element.dataset.i18nLabel);
  }
}
