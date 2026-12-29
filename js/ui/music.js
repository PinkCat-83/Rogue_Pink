// Background music. Only one track sounds at a time, and it repeats until it is changed.

const TRACKS = {
  title: "content/music/Alone in the Chamber.ogg",
  dungeon: "content/music/Moody Dungeon.ogg",
};
// From 0 (silent) to 1.
export const DEFAULT_VOLUME = 0.2;

export class Music {
  constructor() {
    // The same element plays every track, because some browsers give permission to each one.
    this.audio = new Audio();
    this.audio.loop = true;
    // iPhones ignore the volume of an element, so there it goes through an amplifier instead.
    this.audio.volume = DEFAULT_VOLUME;
    this.needsAmplifier = Math.abs(this.audio.volume - DEFAULT_VOLUME) > 0.01;
    this.amplifier = null;
    this.level = DEFAULT_VOLUME;
    // Addresses of the tracks that are already loaded.
    this.urls = {};
    // Name of the track that should be playing, or null for silence.
    this.track = null;
    // Browsers allow no sound until the player presses something, so it is tried again then.
    for (const type of ["pointerup", "click", "keydown"]) {
      addEventListener(type, () => this.resume(), { capture: true });
    }
  }

  get isMuted() {
    return this.audio.muted;
  }

  set isMuted(value) {
    this.audio.muted = value;
  }

  get volume() {
    return this.level;
  }

  set volume(value) {
    this.level = value;
    if (!this.needsAmplifier) this.audio.volume = value;
    else if (this.amplifier) this.amplifier.gain.value = value;
  }

  addAmplifier() {
    const context = new AudioContext();
    this.amplifier = context.createGain();
    this.amplifier.gain.value = this.level;
    context.createMediaElementSource(this.audio).connect(this.amplifier);
    this.amplifier.connect(context.destination);
  }

  // Loads every track. If one fails, the game goes on without it.
  // They are kept whole in memory because repeating a track fails with simple servers.
  async load() {
    await Promise.all(Object.entries(TRACKS).map(async ([name, path]) => {
      try {
        const response = await fetch(path);
        if (!response.ok) throw new Error("File not found");
        this.urls[name] = URL.createObjectURL(await response.blob());
      } catch (error) {
        console.warn(`Music not loaded: ${path}`, error);
        return;
      }
      if (this.track === name) this.startTrack();
    }));
  }

  // Goes on without a cut if the track is already playing.
  play(name) {
    if (this.track === name) return;
    this.stop();
    this.track = name;
    this.startTrack();
  }

  stop() {
    this.track = null;
    this.audio.pause();
  }

  startTrack() {
    if (!this.urls[this.track]) return;
    this.audio.src = this.urls[this.track];
    this.resume();
  }

  resume() {
    if (!this.urls[this.track]) return;
    if (this.needsAmplifier) {
      if (!this.amplifier) this.addAmplifier();
      this.amplifier.context.resume().catch(() => {});
    }
    if (!this.audio.paused) return;
    // It is rejected while the browser does not allow sound or if the file is damaged.
    this.audio.play().catch(() => {});
  }
}
