// Offline renders of the original synthesizer. Preloading the 1.4 KB click
// also lets the browser prepare media playback off the interaction path.
export class StudioSound {
  private click = new Audio("/sounds/clipClick.mp3");
  private ctx: AudioContext | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private loadingBuffers = new Map<string, Promise<AudioBuffer | null>>();
  private fallbackPool = new Map<string, HTMLAudioElement>();
  private ambience?: HTMLAudioElement;
  private warmTimer = 0;
  private lastNotchTs = 0;
  public enabled = true;

  constructor() {
    try {
      const saved = localStorage.getItem("studio-sound");
      if (saved !== null) this.enabled = saved === "on";
    } catch {
      // ignore storage errors
    }
  }

  public toggle(): boolean {
    this.enabled = !this.enabled;
    try {
      localStorage.setItem("studio-sound", this.enabled ? "on" : "off");
    } catch {
      // ignore
    }
    if (this.enabled) {
      this.clipClick();
    } else {
      this.click.pause();
      for (const el of this.fallbackPool.values()) el.pause();
      this.setVinylAmbience(false);
    }
    return this.enabled;
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume().catch(() => {});
      return this.ctx;
    }
    const Ctor = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      this.ctx = new Ctor();
      if (this.ctx.state === "suspended") void this.ctx.resume().catch(() => {});
      return this.ctx;
    } catch {
      return null;
    }
  }

  private loadBuffer(name: string): Promise<AudioBuffer | null> {
    const cached = this.buffers.get(name);
    if (cached) return Promise.resolve(cached);
    const inflight = this.loadingBuffers.get(name);
    if (inflight) return inflight;
    const ctx = this.ensureContext();
    if (!ctx) return Promise.resolve(null);
    const p = fetch(`/sounds/${name}.mp3`)
      .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error("fetch failed"))))
      .then((ab) => ctx.decodeAudioData(ab))
      .then((decoded) => {
        this.buffers.set(name, decoded);
        return decoded;
      })
      .catch(() => null)
      .finally(() => {
        this.loadingBuffers.delete(name);
      });
    this.loadingBuffers.set(name, p);
    return p;
  }

  private start(player: HTMLAudioElement): void {
    player.play().catch((error) => {
      // Rapid input may replace a pending effect. Autoplay can also be blocked.
      if (error.name !== "AbortError" && error.name !== "NotAllowedError") {
        console.warn("Studio sound unavailable", error);
      }
    });
  }

  private playFallback(name: string, rate = 1, volume = 1): void {
    let player = this.fallbackPool.get(name);
    if (!player) {
      player = new Audio(`/sounds/${name}.mp3`);
      player.preload = "auto";
      this.fallbackPool.set(name, player);
    } else if (player.currentTime) {
      player.currentTime = 0;
    }
    player.preservesPitch = false;
    player.playbackRate = rate;
    player.volume = volume;
    this.start(player);
  }

  private play(name: string, rate = 1, volume = 1): void {
    if (!this.enabled || document.hidden) return;
    const cached = this.buffers.get(name);
    const ctx = this.ctx;
    if (ctx && cached) {
      if (ctx.state === "suspended") void ctx.resume().catch(() => {});
      try {
        const src = ctx.createBufferSource();
        src.buffer = cached;
        src.playbackRate.value = rate;
        if (volume < 0.99) {
          const gain = ctx.createGain();
          gain.gain.value = volume;
          src.connect(gain);
          gain.connect(ctx.destination);
        } else {
          src.connect(ctx.destination);
        }
        src.start();
        return;
      } catch {
        // fall through to HTMLAudio fallback
      }
    }
    this.playFallback(name, rate, volume);
    if (this.ctx) {
      void this.loadBuffer(name);
      return;
    }
    // Creating the first audio device can block for an entire transition.
    // Keep using the preloaded clips until the current gesture sequence settles.
    window.clearTimeout(this.warmTimer);
    this.warmTimer = window.setTimeout(() => {
      // While the deck is visible, keep using the existing audio clips.
      // Opening another audio device here can block the spinning platter.
      if (!this.enabled || document.hidden || document.getElementById("modal-vinyl")?.classList.contains("is-open")) return;
      if (!this.ensureContext()) return;
      for (const clip of this.fallbackPool.keys()) void this.loadBuffer(clip);
    }, 1100);
  }

  public clipClick(): void {
    if (!this.enabled || document.hidden) return;
    if (this.buffers.has("clipClick")) {
      this.play("clipClick");
      return;
    }
    if (this.ctx) void this.loadBuffer("clipClick");
    if (this.click.currentTime) this.click.currentTime = 0;
    this.start(this.click);
  }

  public prepareBook(): void {
    if (!this.enabled) return;
    if (!this.fallbackPool.has("pageFlip")) {
      const player = new Audio("/sounds/pageFlip.mp3");
      player.preload = "auto";
      this.fallbackPool.set("pageFlip", player);
    }
    if (this.ctx && !this.buffers.has("pageFlip")) {
      void this.loadBuffer("pageFlip");
    }
  }

  public pageFlip(): void {
    this.play("pageFlip");
  }

  public vinylNeedleDrop(): void { this.play("vinylNeedleDrop"); }
  public copyGlint(): void { this.play("copyGlint"); }
  public cardFlip(): void { this.play("cardFlip"); }

  public ropePluck(u = 0.5, intensity = 0.6): void {
    const hz = 118 + Math.sin(u * Math.PI) * 58 + (Math.random() - 0.5) * 8;
    this.play("ropePluck", hz / 144, Math.max(0.15, Math.min(1, intensity)));
  }

  public tickNotch(pitchRatio = 0.5): void {
    const now = performance.now();
    if (now - this.lastNotchTs < 38) return;
    this.lastNotchTs = now;
    this.play("tickNotch", (620 + Math.max(0, Math.min(1, pitchRatio)) * 340) / 790);
  }

  public sheetSlide(opening = true): void {
    this.play(opening ? "sheetSlide" : "sheetSlide-back");
  }

  public lampSwitch(toDark = true): void {
    this.play(toDark ? "lampSwitch" : "lampSwitch-back");
  }

  public setVinylAmbience(active: boolean): void {
    if (!active || !this.enabled) {
      this.ambience?.pause();
      return;
    }
    const loop = this.ambience ??= new Audio("/sounds/setVinylAmbience.mp3");
    loop.loop = true;
    this.start(loop);
  }
}
