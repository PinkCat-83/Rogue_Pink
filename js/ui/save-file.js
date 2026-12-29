// Saves a text as a file on the player's computer.

// Inside a Claude artifact pages cannot download by themselves: they have to
// ask the viewer. Everywhere else, the browser does it.
const viewer = window.claude?.use?.("downloads").catch(() => null);

// Returns true when the file was handed over to the player.
export async function saveTextFile(filename, text) {
  try {
    if (viewer) {
      const downloads = await viewer;
      if (!downloads) return false;
      await downloads.save({ filename, data: text });
      return true;
    }
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const link = Object.assign(document.createElement("a"), { href: url, download: filename });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return true;
  } catch {
    return false;
  }
}
