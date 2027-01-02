// Keeps the adventure in the browser, so it can go on after closing the page. There is only one.

import { SAVE_VERSION } from "../core/saved-game.js";

const STORAGE_KEY = "pink-rogue-saved-game";

// Returns false if the browser does not allow it, as when storage is blocked or full.
export function storeGame(game) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(game));
    return true;
  } catch {
    return false;
  }
}

// Returns null when there is none that this version of the game can read.
export function readStoredGame() {
  try {
    const game = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return game?.version === SAVE_VERSION ? game : null;
  } catch {
    return null;
  }
}

export function forgetStoredGame() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // If storage is blocked, there was nothing to forget.
  }
}
